export function notFound(message = '見つかりません') {
  const err = new Error(message);
  err.status = 404;
  return err;
}
