// The same masking as android-test's logcat.txt in the justfile. Change both together.
export const redact = (log: string) =>
  log
    .replace(/(bearer )[^ ,;"\n]+/gi, '$1<redacted>')
    .replace(
      /((?:authorization|token|password|secret|api[_-]?key|cookie)"?[=: ]+)[^ ,;"\n]+/gi,
      '$1<redacted>',
    );
