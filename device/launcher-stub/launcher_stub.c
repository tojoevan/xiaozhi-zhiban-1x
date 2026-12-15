/* Minimal launcher stub for B plan (register + keepalive, no UI yet) */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <unistd.h>
#include <signal.h>
#include <fcntl.h>
#include <time.h>
#include <errno.h>
#include <sys/stat.h>
#include <sys/mount.h>
#include "applib_api.h"

extern int applib_register_app(const char *appname);
extern int applib_unregister_app(const char *appname);

static volatile sig_atomic_t g_run = 1;
static void on_term(int sig) { (void)sig; g_run = 0; }

static void logmsg(const char *fmt, ...)
{
    FILE *f = fopen("/var/upgrade/launcher_stub.log", "a");
    if (!f) return;
    time_t t = time(NULL);
    struct tm tmv;
    localtime_r(&t, &tmv);
    fprintf(f, "[%02d:%02d:%02d] ", tmv.tm_hour, tmv.tm_min, tmv.tm_sec);
    va_list ap;
    va_start(ap, fmt);
    vfprintf(f, fmt, ap);
    va_end(ap);
    fputc('\n', f);
    fclose(f);
}

int main(int argc, char **argv)
{
    const char *name = getenv("STUB_NAME");
    if (!name || !name[0]) name = "launcher";

    logmsg("boot pid=%d argc=%d name=%s argv0=%s", (int)getpid(), argc, name, argc > 0 ? argv[0] : "(null)");
    mkdir("/dev/mqueue", 0755);
    mount("none", "/dev/mqueue", "mqueue", 0, NULL);

    signal(SIGTERM, on_term);
    signal(SIGINT, on_term);
    signal(SIGPIPE, SIG_IGN);

    int reg = applib_register_app(name);
    logmsg("pre applib_register_app(%s)=%d errno=%d", name, reg, errno);

    int ret = applib_init(argc, argv);
    logmsg("applib_init(argc=%d argv0=%s)=%d errno=%d", argc, argc > 0 ? argv[0] : "(null)", ret, errno);
    if (!ret) {
        logmsg("applib_init failed, stay alive without applib");
        while (g_run) sleep(1);
        return 0;
    }

    while (g_run) {
        char buf[1024];
        int n = get_msg(buf);
        if (n > 0) {
            dispatch_msg(buf);
        } else {
            usleep(200000);
        }
    }

    applib_unregister_app(name);
    applib_quit();
    logmsg("exit clean");
    return 0;
}
