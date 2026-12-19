const appendIfText = (parts, label, value) => {
  if (typeof value === "string" && value.length > 0) {
    parts.push(`${label}=${value}`);
  }
};

const appendIfNumber = (parts, label, value) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    parts.push(`${label}=${value}`);
  }
};

export const formatSmokeFailure = ({ label, error, context = {} }) => {
  const message = error instanceof Error ? error.message : String(error);
  const parts = [`${label}=FAIL ${message}`];
  const cause = error instanceof Error ? error.cause : null;

  if (cause && typeof cause === "object") {
    appendIfText(parts, "cause", cause.code);
    appendIfText(parts, "host", cause.hostname);
    appendIfText(parts, "syscall", cause.syscall);
    appendIfNumber(parts, "errno", cause.errno);
  }

  for (const [key, value] of Object.entries(context)) {
    appendIfText(parts, key, value);
  }

  return parts.join(" ");
};
