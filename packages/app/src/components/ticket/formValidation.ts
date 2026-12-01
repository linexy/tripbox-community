export type FormFieldErrors = Record<string, string>;
type ZodLikeError = {
  issues: Array<{
    path: Array<string | number>;
    message: string;
  }>;
};

const fallbackMessage = '输入内容不符合要求';

// zod invalid_type 的英文报错,如 "Expected number, received nan"
const invalidTypePattern = /^(expected .+, received .+|invalid input: expected .+)$/i;

function getIssueMessage(label: string, message: string) {
  if (!message || message === 'Invalid input') return `${label}${fallbackMessage}`;
  if (message === '该字段不能为空') return `${label}不能为空`;
  if (invalidTypePattern.test(message)) return `${label}格式不正确`;
  return message;
}

export function mapZodFieldErrors(
  error: ZodLikeError,
  fieldLabels: Record<string, string>,
): FormFieldErrors {
  const fieldErrors: FormFieldErrors = {};

  for (const issue of error.issues) {
    const key = typeof issue.path[0] === 'string' ? issue.path[0] : 'form';
    if (fieldErrors[key]) continue;

    const label = fieldLabels[key] ?? '该字段';
    fieldErrors[key] = getIssueMessage(label, issue.message);
  }

  return fieldErrors;
}

const formDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatFormDateTime(iso: string) {
  if (!iso) return '';
  return formDateTimeFormatter.format(new Date(iso));
}
