import React from "react";
import { useAuth } from "@/hooks/use-auth-context";
import { EmployeeDashboard } from "./EmployeeDashboard";
import { AdminDashboard } from "./AdminDashboard";
import { ManagerDashboard } from "./ManagerDashboard";
import { Loader2 } from "lucide-react";

export function DashboardRouter() {
  const { user, isLoading } = useAuth();

  if (isLoading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>;
  if (!user) return null;

  if (user.role === "SUPER_ADMIN") {
    return <AdminDashboard />;
  }

  if (user.role === "MANAGER") {
    return <ManagerDashboard />;
  }

  return <EmployeeDashboard />;
}
