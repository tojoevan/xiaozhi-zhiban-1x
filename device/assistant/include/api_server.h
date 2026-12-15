#ifndef API_SERVER_H
#define API_SERVER_H

int api_server_start(void);
void api_server_stop(void);
void api_server_write_status(void);
void api_server_write_config(void);
void api_server_check_commands(void);

/* 音量统一入口：调整原生音量(±delta, 范围 0-40)并通知屏幕 OSD，返回新音量(-1=失败) */
int volume_adjust(int delta);
/* 写 /tmp/volume_osd（stub 读取显示音量条）：内容 "vol 单调时钟ms" */
void volume_osd_notify(int vol);

#endif
