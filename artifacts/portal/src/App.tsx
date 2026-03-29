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
import { DashboardRouter } from "@/pages/dashboard/DashboardRouter";
import { ChatPage } from "@/pages/chat/ChatPage";
import { DocumentsPage } from "@/pages/documents/DocumentsPage";
import { DepartmentsPage } from "@/pages/departments/DepartmentsPage";
import { UsersPage } from "@/pages/users/UsersPage";
import { ObjectivesPage } from "@/pages/objectives/ObjectivesPage";
import { HypeBoardPage } from "@/pages/feed/HypeBoardPage";
import { ActivityLogPage } from "@/pages/admin/ActivityLogPage";
import { LeaderboardPage } from "@/pages/leaderboard/LeaderboardPage";
import { ShopPage } from "@/pages/shop/ShopPage";
import { KpiTasksPage } from "@/pages/kpi/KpiTasksPage";
import { WorkspacePage } from "@/pages/workspace/WorkspacePage";
import { HRDashboardPage } from "@/pages/hr/HRDashboardPage";
import { HRKpiFrameworkPage } from "@/pages/hr/HRKpiFrameworkPage";
import { HRWeeklyTrackingPage } from "@/pages/hr/HRWeeklyTrackingPage";
import { HROpsPage } from "@/pages/hr/HROpsPage";
import { CompanyStructurePage } from "@/pages/org/CompanyStructurePage";
import { SpinPage } from "@/pages/spin/SpinPage";
import { useEffect } from "react";

const queryClient = new QueryClient();

function ProtectedRoute({ component: Component, allowedRoles }: { component: React.ElementType, allowedRoles?: string[] }) {
  const { user, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!isLoading && !user) setLocation("/login");
    else if (!isLoading && user && allowedRoles && !allowedRoles.includes(user.role)) setLocation("/");
  }, [user, isLoading, allowedRoles, setLocation]);

  if (isLoading || !user) return null;
  if (allowedRoles && !allowedRoles.includes(user.role)) return null;
  return <Component />;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/verify" component={Verify} />
      <Route path="/">
        <Layout><ProtectedRoute component={DashboardRouter} /></Layout>
      </Route>
      <Route path="/chat">
        <Layout><ProtectedRoute component={ChatPage} /></Layout>
      </Route>
      <Route path="/documents">
        <Layout><ProtectedRoute component={DocumentsPage} /></Layout>
      </Route>
      <Route path="/objectives">
        <Layout><ProtectedRoute component={ObjectivesPage} /></Layout>
      </Route>
      <Route path="/departments">
        <Layout><ProtectedRoute component={DepartmentsPage} allowedRoles={["SUPER_ADMIN"]} /></Layout>
      </Route>
      <Route path="/users">
        <Layout><ProtectedRoute component={UsersPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} /></Layout>
      </Route>
      <Route path="/feed">
        <Layout><ProtectedRoute component={HypeBoardPage} /></Layout>
      </Route>
      <Route path="/leaderboard">
        <Layout><ProtectedRoute component={LeaderboardPage} /></Layout>
      </Route>
      <Route path="/activity-log">
        <Layout><ProtectedRoute component={ActivityLogPage} allowedRoles={["SUPER_ADMIN"]} /></Layout>
      </Route>
      <Route path="/shop">
        <Layout><ProtectedRoute component={ShopPage} /></Layout>
      </Route>
      <Route path="/tasks">
        <Layout><ProtectedRoute component={KpiTasksPage} /></Layout>
      </Route>
      <Route path="/workspace">
        <Layout><ProtectedRoute component={WorkspacePage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} /></Layout>
      </Route>
      <Route path="/hr-dashboard">
        <Layout><ProtectedRoute component={HRDashboardPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} /></Layout>
      </Route>
      <Route path="/hr-kpis">
        <Layout><ProtectedRoute component={HRKpiFrameworkPage} /></Layout>
      </Route>
      <Route path="/hr-weekly">
        <Layout><ProtectedRoute component={HRWeeklyTrackingPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} /></Layout>
      </Route>
      <Route path="/hr-ops">
        <Layout><ProtectedRoute component={HROpsPage} allowedRoles={["SUPER_ADMIN", "MANAGER"]} /></Layout>
      </Route>
      <Route path="/company-structure">
        <Layout><ProtectedRoute component={CompanyStructurePage} allowedRoles={["SUPER_ADMIN"]} /></Layout>
      </Route>
      <Route path="/spin">
        <Layout><ProtectedRoute component={SpinPage} /></Layout>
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
