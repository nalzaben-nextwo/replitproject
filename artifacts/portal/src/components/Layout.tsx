import React from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  LayoutDashboard, FolderOpen, Target, Users, Building, 
  LogOut, MessageSquare, Loader2, Bot, Flame, ClipboardList, Trophy
} from "lucide-react";
import { cn } from "@/lib/utils";

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const [location] = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-12 h-12 text-primary animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <>{children}</>;
  }

  const navItems = [
    { 
      label: "Dashboard", 
      icon: LayoutDashboard, 
      href: "/",
      show: true 
    },
    { 
      label: "Hype Board", 
      icon: Flame, 
      href: "/feed",
      show: true,
      special: true
    },
    { 
      label: "Departments", 
      icon: Building, 
      href: "/departments",
      show: user.role === "SUPER_ADMIN" 
    },
    { 
      label: "Users", 
      icon: Users, 
      href: "/users",
      show: user.role === "SUPER_ADMIN" || user.role === "MANAGER" 
    },
    { 
      label: "Documents",
      icon: FolderOpen, 
      href: "/documents",
      show: true 
    },
    { 
      label: "Objectives",
      icon: Target, 
      href: "/objectives",
      show: true 
    },
    { 
      label: "AI Assistant",
      icon: Bot, 
      href: "/chat",
      show: true 
    },
    {
      label: "Leaderboard",
      icon: Trophy,
      href: "/leaderboard",
      show: true,
    },
    { 
      label: "Activity Log",
      icon: ClipboardList, 
      href: "/activity-log",
      show: user.role === "SUPER_ADMIN"
    }
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      <aside className="w-full md:w-64 bg-card border-r border-border/50 flex flex-col shrink-0 relative z-20">
        <div className="p-5 border-b border-border/50 flex items-center gap-3">
          <img 
            src={`${import.meta.env.BASE_URL}images/nextwo-logo.jpg`} 
            alt="Nextwo" 
            className="w-9 h-9 object-contain rounded-lg"
          />
          <div>
            <h1 className="font-display font-bold text-lg leading-tight">
              <span className="text-primary">Nex</span><span className="text-secondary">two</span>
            </h1>
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">Portal</p>
          </div>
        </div>

        <div className="p-3 flex-1 flex flex-col gap-1 overflow-y-auto">
          {navItems.filter(i => i.show).map((item) => {
            const isActive = location === item.href;
            return (
              <Link 
                key={item.href} 
                href={item.href}
                className={cn(
                  "flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-200 font-medium text-sm group",
                  isActive 
                    ? "bg-primary/10 text-primary border border-primary/15" 
                    : item.special
                      ? "text-orange-400/80 hover:bg-orange-500/[0.06] hover:text-orange-400"
                      : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                )}
              >
                <item.icon className={cn(
                  "w-[18px] h-[18px]",
                  isActive ? "text-primary" : item.special ? "text-orange-400" : "group-hover:text-primary/70"
                )} />
                {item.label}
              </Link>
            );
          })}
        </div>

        <div className="p-4 border-t border-border/50 bg-black/15">
          <div className="flex items-center gap-3 mb-3 px-2">
            <div className="w-9 h-9 rounded-full bg-primary/15 border border-primary/20 flex items-center justify-center text-xl">
              {user.avatarEmoji || user.username.charAt(0).toUpperCase()}
            </div>
            <div className="overflow-hidden">
              <p className="text-sm font-semibold text-foreground truncate">{user.username}</p>
              <p className="text-[10px] uppercase tracking-widest text-accent/80 font-medium truncate">{user.title || user.role.replace('_', ' ')}</p>
            </div>
          </div>
          <button 
            onClick={logout}
            className="flex items-center gap-2 w-full px-4 py-2 text-sm text-destructive hover:bg-destructive/10 rounded-lg transition-colors font-medium"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto relative z-10 pb-20 md:pb-0">
        <div className="max-w-6xl mx-auto p-4 md:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
