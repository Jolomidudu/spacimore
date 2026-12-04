export function formatKobo(amount: string, currency: string) {
  const kobo = BigInt(amount);
  const divisor = BigInt(100);
  const whole = (kobo / divisor).toLocaleString("en-NG");
  const fraction = (kobo % divisor).toString().padStart(2, "0");
  return `${currency} ${whole}.${fraction}`;
}

export function formatStatus(status: string) {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

export function formatDate(value: string) {
  return new Date(value).toLocaleString();
}
