import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AuthProvider, useAuth } from "@/hooks/use-auth-context";
import { Layout } from "@/components/Layout";

import { Login } from "@/pages/auth/Login";
import { Register } from "@/pages/auth/Register";
import { Verify } from "@/pages/auth/Verify";
import { ChatPage } from "@/pages/chat/ChatPage";
import { ActivityLogPage } from "@/pages/admin/ActivityLogPage";
import IntegrationSettingsPage from "@/pages/IntegrationSettingsPage";
import { UsersPage } from "@/pages/users/UsersPage";
import { DepartmentsPage } from "@/pages/departments/DepartmentsPage";
import { ShopPage } from "@/pages/shop/ShopPage";
import { SpinPage } from "@/pages/spin/SpinPage";
import { HRKpiPage } from "@/pages/hr-kpis/HRKpiPage";
import { HRKpiDashboardPage } from "@/pages/hr-kpis/HRKpiDashboardPage";
import { HeadcountPage } from "@/pages/hr-kpis/HeadcountPage";
import { PoliciesPage } from "@/pages/policies/PoliciesPage";
import { MyHRKpisPage, MyAMKpisPage, MySalesKpisPage } from "@/pages/my-kpis/MyPersonalKpisPage";
import { AMDashboardHome } from "@/pages/am-kpis/AMDashboardHome";
import { HRBPDashboardPage } from "@/pages/hrbp/HRBPDashboardPage";
import { SalesKpiDashboardPage } from "@/pages/sales-kpis/SalesKpiDashboardPage";
import { SalesKpiDataPage } from "@/pages/sales-kpis/SalesKpiDataPage";
import { useEffect } from "react";

const queryClient = new QueryClient();

function SmartRedirect() {
  const { user, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (isLoading) return;
    if (!user) { setLocation("/login"); return; }
    const deptName = ((user as unknown as { departmentName?: string | null }).departmentName ?? "").toLowerCase();
    const words = deptName.split(/[^a-z0-9]+/);
    if (user.role === "SUPER_ADMIN") {
      setLocation("/hr-kpis");
    } else if (words.includes("hrbp")) {
      setLocation("/hrbp-kpis");
    } else if (words.includes("sales")) {
      setLocation("/my-sales-kpis");
    } else if (words.some((w) => ["am", "account"].includes(w))) {
      setLocation("/my-am-kpis");
    } else {
      setLocation("/my-kpis");
    }
  }, [user, isLoading]);

  return null;
}

function ProtectedRoute({
  component: Component,
  allowedRoles,
  allowedDeptKeywords,
}: {
  component: React.ElementType;
  allowedRoles?: string[];
  allowedDeptKeywords?: string[];
}) {
  const { user, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  const deptName = ((user as unknown as { departmentName?: string | null })?.departmentName ?? "").toLowerCase();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const isManager    = user?.role === "MANAGER";
  const hasDeptAccess =
    !allowedDeptKeywords ||
    isSuperAdmin ||
    allowedDeptKeywords.some((kw) => deptName.split(/[^a-z0-9]+/).includes(kw));

  useEffect(() => {
    if (!isLoading && !user) setLocation("/login");
    else if (!isLoading && user && allowedRoles && !allowedRoles.includes(user.role)) setLocation("/");
    else if (!isLoading && user && !hasDeptAccess) setLocation("/");
  }, [user, isLoading, allowedRoles, hasDeptAccess, setLocation]);

  if (isLoading || !user) return null;
  if (allowedRoles && !allowedRoles.includes(user.role)) return null;
  if (!hasDeptAccess) return null;
  return <Component />;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/verify" component={Verify} />
      <Route path="/">
        <SmartRedirect />
      </Route>
      <Route path="/hr-kpis">
        <Layout><ProtectedRoute component={HRKpiDashboardPage} allowedRoles={["SUPER_ADMIN", "MANAGER", "EMPLOYEE"]} allowedDeptKeywords={["hr", "human"]} /></Layout>
      </Route>
      <Route path="/hr-kpis/data">
        <Layout><ProtectedRoute component={HRKpiPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} allowedDeptKeywords={["hr", "human"]} /></Layout>
      </Route>
      <Route path="/hr-joiners-leavers">
        <Layout><ProtectedRoute component={HeadcountPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} allowedDeptKeywords={["hr", "human"]} /></Layout>
      </Route>
      <Route path="/my-kpis">
        <Layout><ProtectedRoute component={MyHRKpisPage} allowedDeptKeywords={["hr", "human"]} /></Layout>
      </Route>
      <Route path="/my-am-kpis">
        <Layout><ProtectedRoute component={MyAMKpisPage} allowedDeptKeywords={["am", "account"]} /></Layout>
      </Route>
      <Route path="/policies">
        <Layout><ProtectedRoute component={PoliciesPage} /></Layout>
      </Route>
      <Route path="/chat">
        <Layout><ProtectedRoute component={ChatPage} /></Layout>
      </Route>
      <Route path="/users">
        <Layout><ProtectedRoute component={UsersPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} /></Layout>
      </Route>
      <Route path="/departments">
        <Layout><ProtectedRoute component={DepartmentsPage} allowedRoles={["SUPER_ADMIN"]} /></Layout>
      </Route>
      <Route path="/activity-log">
        <Layout><ProtectedRoute component={ActivityLogPage} allowedRoles={["SUPER_ADMIN"]} /></Layout>
      </Route>
        <Route path="/integrations">
          <Layout><ProtectedRoute component={IntegrationSettingsPage} allowedRoles={["SUPER_ADMIN"]} /></Layout>
        </Route>
      <Route path="/shop">
        <Layout><ProtectedRoute component={ShopPage} /></Layout>
      </Route>
      <Route path="/spin">
        <Layout><ProtectedRoute component={SpinPage} /></Layout>
      </Route>
      <Route path="/am-kpis">
        <Layout><ProtectedRoute component={AMDashboardHome} allowedRoles={["SUPER_ADMIN", "MANAGER", "EMPLOYEE"]} allowedDeptKeywords={["am", "account"]} /></Layout>
      </Route>
      <Route path="/hrbp-kpis">
        <Layout><ProtectedRoute component={HRBPDashboardPage} allowedRoles={["SUPER_ADMIN", "MANAGER", "EMPLOYEE"]} allowedDeptKeywords={["hrbp"]} /></Layout>
      </Route>
      <Route path="/sales-kpis">
        <Layout><ProtectedRoute component={SalesKpiDashboardPage} allowedRoles={["SUPER_ADMIN", "MANAGER", "EMPLOYEE"]} allowedDeptKeywords={["sales"]} /></Layout>
      </Route>
      <Route path="/sales-kpis/data">
        <Layout><ProtectedRoute component={SalesKpiDataPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} allowedDeptKeywords={["sales"]} /></Layout>
      </Route>
      <Route path="/my-sales-kpis">
        <Layout><ProtectedRoute component={MySalesKpisPage} allowedDeptKeywords={["sales"]} /></Layout>
      </Route>
      <Route path="/dashboard">
        <SmartRedirect />
      </Route>
      <Route>
        <Layout><NotFound /></Layout>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AuthProvider>
            <Router />
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
