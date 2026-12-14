interface MySqlErrorLike {
  code?: unknown;
}

export function isDuplicateEntryError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as MySqlErrorLike).code === 'ER_DUP_ENTRY'
  );
}
