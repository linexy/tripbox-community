import { app, config } from './app.js';
import { closeDatabase } from './db/sqlite.js';
import { stopRail12306KeepaliveScheduler } from './services/rail12306KeepaliveService.js';
import { flushRail12306Sessions } from './services/rail12306SessionService.js';
import { stopSaleReminderScheduler } from './services/saleReminderSchedulerService.js';
import { stopTrainReminderScheduler } from './services/trainReminderSchedulerService.js';

const server = app.listen(config.port, config.host, () => {
  console.log(`TripBox server running at http://${config.host}:${config.port}`);
});

let shuttingDown = false;

function shutdown(signal: string, exitCode = 0) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`收到 ${signal}，正在关闭 TripBox server...`);

  // 停掉后台调度器
  try {
    stopRail12306KeepaliveScheduler();
    stopSaleReminderScheduler();
    stopTrainReminderScheduler();
    flushRail12306Sessions();
  } catch (error) {
    console.error('停止后台调度器失败:', error);
  }

  const forceCloseTimer = setTimeout(() => {
    console.error('TripBox server 关闭超时，准备强制退出');
    closeDatabase();
    process.exit(1);
  }, 10_000);
  forceCloseTimer.unref?.();

  server.close((error) => {
    clearTimeout(forceCloseTimer);

    if (error) {
      console.error('TripBox server 关闭失败:', error);
      closeDatabase();
      process.exit(1);
      return;
    }

    closeDatabase();
    process.exit(exitCode);
  });
}

process.on('unhandledRejection', (reason) => {
  // 只记日志，不退出进程
  console.error('未处理的 Promise rejection:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('未捕获的异常:', error);
  shutdown('uncaughtException', 1);
});

process.once('SIGINT', () => {
  shutdown('SIGINT');
});

process.once('SIGTERM', () => {
  shutdown('SIGTERM');
});

process.once('exit', () => {
  closeDatabase();
});
