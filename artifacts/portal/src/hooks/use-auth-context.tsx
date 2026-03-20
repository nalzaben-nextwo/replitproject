import React, { createContext, useContext, useEffect } from "react";
import { useGetSession, useLogout, type User } from "@workspace/api-client-react";
import { useLocation } from "wouter";

interface AuthContextType {
  user: User | null | undefined;
  isLoading: boolean;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: undefined,
  isLoading: true,
  logout: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [, setLocation] = useLocation();
  const { data: sessionData, isLoading, isError, refetch } = useGetSession({
    query: {
      retry: false,
      queryKey: ["/api/auth/session"],
    },
  });
  const logoutMutation = useLogout();

  const handleLogout = async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (err) {
      console.error("Logout failed", err);
    } finally {
      window.location.href = import.meta.env.BASE_URL + "login";
    }
  };

  const user = sessionData?.user;

  // Global redirect logic for protected routes can be tricky here, 
  // better to handle it at the layout/route level, but we provide the state.

  return (
    <AuthContext.Provider value={{ user, isLoading, logout: handleLogout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
