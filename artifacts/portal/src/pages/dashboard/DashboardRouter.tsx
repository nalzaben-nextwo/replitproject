import React from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { EmployeeDashboard } from "./EmployeeDashboard";
import { Loader2 } from "lucide-react";
// For simplicity in this generated code, we will render EmployeeDashboard for everyone as the base dashboard,
// but usually you'd have AdminDashboard and ManagerDashboard. 
// Manager/Admin specific management happens on the /users, /departments, /documents, /objectives pages.

export function DashboardRouter() {
  const { user, isLoading } = useAuth();

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;
  if (!user) return null;

  // The EmployeeDashboard shows gamified KPIs for the logged-in user.
  // This is cool for all roles to see their own stats.
  return <EmployeeDashboard />;
}
