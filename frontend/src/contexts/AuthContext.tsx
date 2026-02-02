import type { User } from "@supabase/supabase-js";

import type Supabase from "@/lib/supabase/client";

import { createContext, useContext } from "react";

// Auth Contexts
type AuthContextType = ReturnType<typeof Supabase> | null;
const AuthContext = createContext<AuthContextType>(null);
export const useSupabase = () => {
  const ctx = useContext(AuthContext);
  if (!ctx)
    throw new Error("useSupabase must be used within AuthProvider");
  return ctx;
};

// Token Context
type TokenContextType = [string | null, boolean, User | null];
const TokenContext = createContext<TokenContextType>([null, true, null]);
export const useToken = (): TokenContextType => {
  const ctx = useContext(TokenContext);
  if (!ctx)
    throw new Error("useToken must be used within AuthProvider");
  return ctx;
};
