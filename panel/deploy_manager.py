"""
deploy_manager.py — launcher（launcher-stub）部署 / 回滚与升级安全（P0）

流程（与旧 /tmp/deploy_stub.sh 等价，但带备份、校验与自动回滚）：
1. 远构建机编译 device/launcher-stub/launcher_stub.c -> launcher_new
2. 下载设备当前二进制到本地 launcher_backups/，并在设备上 cp 为 launcher_new.bak
3. 上传 launcher_new.tmp 到 /var/upgrade，md5 校验一致才继续
4. 停 resp / launcher -> cat tmp > launcher_new（原地保留 inode）-> 重启 resp
5. 校验 launcher 进程存活、.launcher_version 版本、二进制 md5；失败自动用 .bak 回滚
6. 回滚接口同样校验 md5 与进程存活

注意：设备 /usr/bin/launcher 是开机 bind 到 /var/upgrade/launcher_new（inode），
必须原地 cat 覆盖，不能 mv/rm 后再写。
"""

import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from urllib.parse import quote
from urllib.request import Request, urlopen

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(BASE_DIR)
STUB_SRC = os.path.join(REPO_ROOT, "device", "launcher-stub", "launcher_stub.c")
BACKUP_DIR = os.path.join(BASE_DIR, "launcher_backups")
STATE_FILE = os.path.join(BASE_DIR, "deploy_state.json")

BUILD_HOST = os.environ.get("ZB_BUILD_HOST", "root@67.215.237.94")
BUILD_DIR = os.environ.get("ZB_BUILD_DIR", "/opt/zb-build/launcher-stub")
SDK_PATH = os.environ.get("ZB_SDK_PATH", "/opt/zb-build/sdk")
TELNET_PORT = int(os.environ.get("XIAOZHI_TELNET_PORT", "23"))

DEV_DIR = "/var/upgrade"
DEV_BIN = DEV_DIR + "/launcher_new"
DEV_TMP = DEV_DIR + "/launcher_new.tmp"
DEV_BAK = DEV_DIR + "/launcher_new.bak"
DEV_VER = DEV_DIR + "/.launcher_version"

_DEPLOY_LOCK = threading.Lock()


def _md5(data):
    return hashlib.md5(data).hexdigest()


def _http_get(host, path, timeout=15):
    """读取设备文件；不存在/失败返回 None"""
    url = "http://%s:8080/api/files/download?path=%s" % (host, quote(path, safe=""))
    try:
        with urlopen(url, timeout=timeout) as r:
            return r.read()
    except Exception:
        return None


def local_source_info():
    try:
        with open(STUB_SRC, "rb") as f:
            data = f.read()
    except OSError as e:
        return {"error": str(e)}
    m = re.search(rb'#define\s+STUB_VERSION\s+"([^"]+)"', data)
    return {"version": m.group(1).decode("ascii") if m else "",
            "md5": _md5(data), "size": len(data)}


def _load_state():
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            d = json.load(f)
            return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _save_state(d):
    try:
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, indent=2)
        os.replace(tmp, STATE_FILE)
    except OSError:
        pass


def device_http_info(host):
    """通过 HTTP 读设备当前 launcher 文件信息（不依赖 telnet）"""
    info = {"md5": "", "version": "", "size": 0, "backup_exists": False, "backup_md5": ""}
    bin_data = _http_get(host, DEV_BIN, timeout=10)
    if bin_data is not None:
        info["md5"] = _md5(bin_data)
        info["size"] = len(bin_data)
    ver_data = _http_get(host, DEV_VER, timeout=5)
    if ver_data:
        info["version"] = ver_data.decode("utf-8", "replace").strip().splitlines()[0].strip() if ver_data.strip() else ""
    bak_data = _http_get(host, DEV_BAK, timeout=10)
    if bak_data is not None:
        info["backup_exists"] = True
        info["backup_md5"] = _md5(bak_data)
    return info


def device_shell(host, command, timeout=10):
    """设备 telnet shell 单条命令（输出落临时文件经 HTTP 读回，避开设备 echo 干扰）"""
    import uuid
    tok = uuid.uuid4().hex[:10]
    out_path = "/var/upgrade/.zb_out_" + tok
    rc_path = "/var/upgrade/.zb_rc_" + tok
    s = socket.create_connection((host, TELNET_PORT), timeout=5)
    s.settimeout(0.5)
    try:
        time.sleep(0.3)
        try:
            s.recv(8192)
        except OSError:
            pass
        s.sendall(("( %s ) > %s 2>&1; echo $? > %s\n" % (command, out_path, rc_path)).encode("utf-8"))
        deadline = time.time() + timeout
        out_data = None
        while time.time() < deadline:
            rc_data = _http_get(host, rc_path, timeout=3)
            if rc_data is not None:
                time.sleep(0.05)
                out_data = _http_get(host, out_path, timeout=3)
                break
            time.sleep(0.15)
        if out_data is None:
            raise RuntimeError("设备命令超时或失败: " + command[:80])
        try:
            s.sendall(("rm -f %s %s\nexit\n" % (out_path, rc_path)).encode("utf-8"))
        except OSError:
            pass
        return out_data.decode("utf-8", "replace")
    finally:
        s.close()


def _parse_md5(out):
    m = re.search(r"\b([0-9a-f]{32})\b", out or "")
    return m.group(1) if m else ""


def _probe_device(host):
    """一次 telnet 返回 launcher 进程 pid、版本文件、二进制 md5、最后一行日志"""
    script = ("pidof launcher 2>/dev/null; echo ---V; cat /var/upgrade/.launcher_version 2>/dev/null; "
              "echo ---M; md5sum /var/upgrade/launcher_new 2>/dev/null; "
              "echo ---L; tail -1 /var/upgrade/launcher_stub.log 2>/dev/null")
    out = device_shell(host, script, timeout=8).replace("\r", "")
    parts = re.split(r"---V|---M|---L", out)
    if len(parts) < 4:
        raise RuntimeError("设备状态输出异常")
    pid_txt = parts[0].strip()
    pid = pid_txt.split()[0] if pid_txt else ""
    ver = parts[1].strip().splitlines()[0].strip() if parts[1].strip() else ""
    md5 = _parse_md5(parts[2])
    log = parts[3].strip().splitlines()[-1].strip() if parts[3].strip() else ""
    return {"pid": pid, "version": ver, "md5": md5, "log": log}


def _build_stub():
    """远构建机编译并取回产物；返回 (local_bin, md5, size, elapsed, out)"""
    if not os.path.exists(STUB_SRC):
        raise RuntimeError("本地源码不存在: " + STUB_SRC)

    def run(argv, timeout):
        try:
            p = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            raise RuntimeError("命令超时: " + argv[0])
        out = (p.stdout or "") + (p.stderr or "")
        if p.returncode != 0:
            raise RuntimeError(out.strip()[-300:] or ("exit %d" % p.returncode))
        return out

    t0 = time.time()
    common = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8"]
    run(["scp", "-q"] + common + [STUB_SRC, BUILD_HOST + ":" + BUILD_DIR + "/"], 25)
    out = run(["ssh"] + common + [BUILD_HOST,
                                  "cd %s && SDK_PATH=%s bash build.sh" % (BUILD_DIR, SDK_PATH)], 120)
    tmpd = tempfile.mkdtemp(prefix="zb-deploy-")
    local_bin = os.path.join(tmpd, "launcher_new")
    run(["scp", "-q"] + common + [BUILD_HOST + ":" + BUILD_DIR + "/build/launcher_new", local_bin], 30)
    with open(local_bin, "rb") as f:
        data = f.read()
    return local_bin, _md5(data), len(data), round(time.time() - t0, 1), out.strip()


def _wait_verify(host, expect_md5, expect_version=None, timeout=8):
    """等 launcher 拉起并连续两次满足 pid 存活 + md5（+版本）一致"""
    deadline = time.time() + timeout
    last = {}
    while time.time() < deadline:
        time.sleep(0.8)
        try:
            p = _probe_device(host)
        except Exception as e:
            last = {"error": str(e)}
            continue
        last = p
        ok = p.get("pid") and p.get("md5") == expect_md5
        if ok and expect_version is not None:
            ok = p.get("version") == expect_version
        if ok:
            time.sleep(1.0)
            try:
                p2 = _probe_device(host)
            except Exception as e:
                last = {"error": str(e)}
                continue
            ok2 = p2.get("pid") and p2.get("md5") == expect_md5
            if ok2 and expect_version is not None:
                ok2 = p2.get("version") == expect_version
            if ok2:
                return True, p2
            last = p2
    return False, last


def _swap_command(src_name, remove_version):
    """停 resp/launcher -> 原地覆盖 launcher_new -> 重启 resp（resp 暂改名防 manager 提前拉起）"""
    cmd = ("cd /var/upgrade && kill -9 $(pidof resp) 2>/dev/null; mv resp resp.off 2>/dev/null; "
           "kill -9 $(pidof launcher) 2>/dev/null; sleep 1; "
           "cat %s > launcher_new && echo SWAPPED_OK" % src_name)
    if remove_version:
        cmd += "; rm -f .launcher_version"
    cmd += "; mv resp.off resp 2>/dev/null; ./resp </dev/null >/dev/null 2>&1 &"
    return cmd


def _rollback_from_bak(host, old_md5):
    """用设备 launcher_new.bak 恢复并校验（回滚后不要求版本文件）"""
    bak_md5 = _parse_md5(device_shell(host, "md5sum /var/upgrade/launcher_new.bak 2>/dev/null", timeout=8))
    if not bak_md5:
        return False, {}, "设备上缺少可用的 launcher_new.bak"
    if old_md5 and bak_md5 != old_md5:
        return False, {}, "launcher_new.bak md5 与预期不符: %s != %s" % (bak_md5[:8], old_md5[:8])
    out = device_shell(host, _swap_command("launcher_new.bak", True), timeout=15).replace("\r", "")
    if "SWAPPED_OK" not in out:
        return False, {}, "回滚替换命令未确认成功: " + out[-120:]
    ok, p = _wait_verify(host, bak_md5, None, timeout=8)
    if ok:
        return True, p, ""
    return False, p, "回滚后进程校验未通过: %s" % str(p)


def _rotate_local_backups(keep=10):
    try:
        names = sorted(n for n in os.listdir(BACKUP_DIR) if n.endswith(".bin"))
        for n in names[:-keep]:
            os.remove(os.path.join(BACKUP_DIR, n))
    except OSError:
        pass


def deploy_launcher(xwebd, host):
    """编译 + 部署 + 校验 + 失败自动回滚；返回 (result_dict, http_status)"""
    if not _DEPLOY_LOCK.acquire(blocking=False):
        return {"ok": False, "error": "部署正在进行中，请稍候"}, 409
    tmpd = None
    steps = []
    try:
        source = local_source_info()
        if source.get("error"):
            return {"ok": False, "error": "读取本地源码失败: " + source["error"], "steps": steps}, 400
        steps.append({"name": "本地源码", "ok": True,
                      "detail": "v%s · md5 %s · %dB" % (source["version"] or "?", source["md5"][:8], source["size"])})

        # 1) 编译
        try:
            local_bin, md5_new, size_new, sec, bout = _build_stub()
            tmpd = os.path.dirname(local_bin)
        except Exception as e:
            steps.append({"name": "远端编译", "ok": False, "detail": str(e)[-240:]})
            return {"ok": False, "error": "远端编译失败: " + str(e)[:200], "steps": steps}, 502
        extra = [ln for ln in bout.splitlines() if "launcher_new" in ln or "warning" in ln.lower() or "error" in ln.lower()]
        steps.append({"name": "远端编译", "ok": True,
                      "detail": "md5 %s · %dB · 用时 %ss%s" % (md5_new[:8], size_new, sec,
                                                             (" · " + extra[-1][:80]) if extra else "")})

        # 2) 预检当前设备状态
        try:
            old = _probe_device(host)
        except Exception as e:
            steps.append({"name": "预检设备", "ok": False, "detail": str(e)[-200:]})
            return {"ok": False, "error": "无法连接设备 shell: " + str(e)[:160], "steps": steps}, 502
        old_md5 = old.get("md5", "")
        old_ver = old.get("version", "")
        if not old_md5:
            steps.append({"name": "预检设备", "ok": False, "detail": "未找到 /var/upgrade/launcher_new"})
            return {"ok": False, "error": "设备上未找到 /var/upgrade/launcher_new，拒绝部署", "steps": steps}, 400
        steps.append({"name": "预检设备", "ok": True,
                      "detail": "运行版本 %s · 二进制 md5 %s · 当前 pid %s" % (
                          ("v" + old_ver) if old_ver else "未知（旧版）", old_md5[:8], old.get("pid") or "无")})

        # 3) 本地 + 设备备份（先备份再动任何东西）
        old_bin = _http_get(host, DEV_BIN, timeout=15)
        if old_bin is None or _md5(old_bin) != old_md5:
            steps.append({"name": "备份旧版", "ok": False, "detail": "下载设备当前二进制失败或 md5 不一致"})
            return {"ok": False, "error": "备份旧版失败（未做任何修改）", "steps": steps}, 502
        os.makedirs(BACKUP_DIR, exist_ok=True)
        ts = time.strftime("%Y%m%d-%H%M%S")
        local_bak = os.path.join(BACKUP_DIR, "launcher_%s_%s.bin" % (ts, old_md5[:8]))
        with open(local_bak, "wb") as f:
            f.write(old_bin)
        _rotate_local_backups()
        bak_out = device_shell(
            host, "cp /var/upgrade/launcher_new /var/upgrade/launcher_new.bak && md5sum /var/upgrade/launcher_new.bak",
            timeout=10).replace("\r", "")
        if _parse_md5(bak_out) != old_md5:
            steps.append({"name": "备份旧版", "ok": False, "detail": "设备 launcher_new.bak 校验失败: " + bak_out[-120:]})
            return {"ok": False, "error": "设备备份校验失败，已中止（未改动 launcher）", "steps": steps}, 502
        steps.append({"name": "备份旧版", "ok": True,
                      "detail": "设备 /var/upgrade/launcher_new.bak + 本地 %s" % os.path.basename(local_bak)})

        # 4) 上传 launcher_new.tmp 并校验 md5
        with open(local_bin, "rb") as f:
            data = f.read()
        try:
            up = xwebd._request("POST", "/api/upload?path=" + quote(DEV_DIR, safe=""),
                                body=data,
                                headers={"Content-Type": "application/octet-stream",
                                         "X-Filename": "launcher_new.tmp"},
                                timeout=30)
        except Exception as e:
            up = {"error": str(e)}
        if not isinstance(up, dict) or up.get("error"):
            steps.append({"name": "上传新二进制", "ok": False, "detail": str((up or {}).get("error", "上传失败"))[:160]})
            return {"ok": False, "error": "上传失败（未改动 launcher）", "steps": steps}, 502
        tmp_md5 = _parse_md5(device_shell(host, "md5sum /var/upgrade/launcher_new.tmp 2>/dev/null", timeout=8))
        if tmp_md5 != md5_new:
            try:
                device_shell(host, "rm -f /var/upgrade/launcher_new.tmp", timeout=6)
            except Exception:
                pass
            steps.append({"name": "上传校验", "ok": False, "detail": "设备 md5 %s ≠ 本地 %s" % (tmp_md5[:8] or "无", md5_new[:8])})
            return {"ok": False, "error": "上传后 md5 校验不一致，已中止（未改动 launcher）", "steps": steps}, 502
        steps.append({"name": "上传校验", "ok": True, "detail": "launcher_new.tmp md5 一致（%s）" % md5_new[:8]})

        # 5) 替换并重启（此时任何失败都走自动回滚）
        try:
            out = device_shell(host, _swap_command("launcher_new.tmp", True), timeout=15).replace("\r", "")
            if "SWAPPED_OK" not in out:
                raise RuntimeError("替换命令未确认: " + out[-140:])
        except Exception as e:
            rb_ok, rb_p, rb_err = _rollback_from_bak(host, old_md5)
            steps.append({"name": "替换重启", "ok": False, "detail": str(e)[-160:]})
            steps.append({"name": "自动回滚", "ok": rb_ok, "detail": "恢复旧版 md5 %s · pid %s%s" % (
                old_md5[:8], rb_p.get("pid") or "无", (" · " + rb_err) if rb_err else "")})
            state = {"time": ts, "version": source["version"], "md5": md5_new, "source_md5": source["md5"],
                     "result": "failed_rolled_back" if rb_ok else "failed"}
            _save_state(state)
            return {"ok": False, "rolled_back": rb_ok,
                    "error": ("替换异常，已自动回滚旧版" if rb_ok else "替换异常且回滚失败，请尽快人工检查设备"),
                    "steps": steps, "state": state}, 502 if not rb_ok else 200

        ok, p = _wait_verify(host, md5_new, source["version"], timeout=8)
        if ok:
            steps.append({"name": "校验运行", "ok": True,
                          "detail": "pid %s · v%s · md5 %s · %s" % (p.get("pid"), source["version"], md5_new[:8], p.get("log", "")[-60:])})
            state = {"time": time.strftime("%Y-%m-%d %H:%M:%S"), "version": source["version"], "md5": md5_new,
                     "source_md5": source["md5"], "old_version": old_ver, "old_md5": old_md5, "result": "success"}
            _save_state(state)
            return {"ok": True, "steps": steps, "state": state, "device": p}, 200

        # 6) 新版本校验失败 -> 自动回滚
        steps.append({"name": "校验运行", "ok": False,
                      "detail": "未通过: %s" % str(p)[:180]})
        rb_ok, rb_p, rb_err = _rollback_from_bak(host, old_md5)
        steps.append({"name": "自动回滚", "ok": rb_ok,
                      "detail": ("已恢复旧版 md5 %s · pid %s%s" % (old_md5[:8], rb_p.get("pid") or "无", (" · " + rb_err) if rb_err else ""))})
        state = {"time": time.strftime("%Y-%m-%d %H:%M:%S"), "version": source["version"], "md5": md5_new,
                 "source_md5": source["md5"], "old_version": old_ver, "old_md5": old_md5,
                 "result": "failed_rolled_back" if rb_ok else "failed"}
        _save_state(state)
        return {"ok": False, "rolled_back": rb_ok,
                "error": ("新版本校验未通过，已自动回滚旧版" if rb_ok else "新版本校验未通过，且自动回滚失败，请立即人工处理"),
                "steps": steps, "state": state}, 200 if rb_ok else 502
    finally:
        if tmpd:
            shutil.rmtree(tmpd, ignore_errors=True)
        _DEPLOY_LOCK.release()


def rollback_launcher(xwebd, host):
    """手动回滚到设备上的 launcher_new.bak；返回 (result_dict, http_status)"""
    if not _DEPLOY_LOCK.acquire(blocking=False):
        return {"ok": False, "error": "部署正在进行中，请稍候"}, 409
    steps = []
    try:
        try:
            cur = _probe_device(host)
        except Exception as e:
            return {"ok": False, "error": "无法连接设备 shell: " + str(e)[:160], "steps": steps}, 502
        bak_md5 = _parse_md5(device_shell(host, "md5sum /var/upgrade/launcher_new.bak 2>/dev/null", timeout=8))
        if not bak_md5:
            return {"ok": False, "error": "设备上没有 launcher_new.bak（尚无部署备份）", "steps": steps}, 400
        if bak_md5 == cur.get("md5"):
            return {"ok": False, "error": "当前运行版本已与备份一致，无需回滚", "steps": steps}, 400
        steps.append({"name": "当前版本", "ok": True,
                      "detail": "v%s · md5 %s" % (cur.get("version") or "未知（旧版）", cur.get("md5", "")[:8])})
        steps.append({"name": "目标备份", "ok": True, "detail": "md5 %s" % bak_md5[:8]})
        rb_ok, rb_p, rb_err = _rollback_from_bak(host, bak_md5)
        steps.append({"name": "回滚并校验", "ok": rb_ok,
                      "detail": ("已恢复备份 · pid %s · md5 %s" % (rb_p.get("pid") or "无", bak_md5[:8])) if rb_ok else rb_err[:180]})
        state = _load_state()
        state.update({"time": time.strftime("%Y-%m-%d %H:%M:%S"), "result": "rolled_back", "md5": bak_md5})
        _save_state(state)
        if rb_ok:
            return {"ok": True, "steps": steps, "device": rb_p, "state": state}, 200
        return {"ok": False, "error": "回滚后校验失败: " + rb_err[:160], "steps": steps}, 502
    finally:
        _DEPLOY_LOCK.release()


def get_status(host):
    state = _load_state()
    dev = device_http_info(host)
    src = local_source_info()
    last_md5 = state.get("md5", "")
    in_sync = bool(dev.get("md5") and last_md5 and dev["md5"] == last_md5 and state.get("result") == "success")
    return {
        "source": src,
        "device": dev,
        "state": state,
        "in_sync": in_sync,
        "deploying": _DEPLOY_LOCK.locked(),
        "build_target": "%s:%s" % (BUILD_HOST, BUILD_DIR),
    }
