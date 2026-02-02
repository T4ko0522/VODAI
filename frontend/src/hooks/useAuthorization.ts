/** トークンから Authorization ヘッダ付きの RequestInit を返す（Hooks は使わないため use プレフィックスなし） */
export const getAuthorization = (token: string | null): RequestInit => {
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
};
