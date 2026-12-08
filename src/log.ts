/**
 * Minimal structured logger. Convex-safe (no process.env, no Node APIs).
 */
export type Logger = {
  error(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
};

export function createLogger(scope: string): Logger {
  const prefix = `[${scope}]`;
  return {
    error(message, data) {
      console.error(prefix, message, data ?? "");
    },
    info(message, data) {
      // eslint-disable-next-line no-console -- info() has always written through console.log; console.info would change the log level hosts see
      console.log(prefix, message, data ?? "");
    },
    warn(message, data) {
      console.warn(prefix, message, data ?? "");
    },
  };
}
