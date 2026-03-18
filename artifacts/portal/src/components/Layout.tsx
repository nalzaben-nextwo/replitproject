import React from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth-context";
import { 
  Sword, Shield, Scroll, Target, Users, Building, 
  LogOut, MessageSquare, Loader2, Sparkles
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
      icon: Sword, 
      href: "/",
      show: true 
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
      label: "Guild Lore", // Documents
      icon: Scroll, 
      href: "/documents",
      show: true 
    },
    { 
      label: "Quests", // Objectives
      icon: Target, 
      href: "/objectives",
      show: user.role === "SUPER_ADMIN" || user.role === "MANAGER" 
    },
    { 
      label: "Oracle", // AI Chat
      icon: Sparkles, 
      href: "/chat",
      show: true 
    }
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-card border-r border-border/50 flex flex-col shrink-0 relative z-20">
        <div className="p-6 border-b border-border/50 flex items-center gap-3">
          <img 
            src={`${import.meta.env.BASE_URL}images/logo.png`} 
            alt="Logo" 
            className="w-10 h-10 object-contain drop-shadow-[0_0_8px_rgba(0,255,255,0.5)]"
          />
          <div>
            <h1 className="font-display font-bold text-lg glow-text-primary leading-tight">Nexus</h1>
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">Guild Portal</p>
          </div>
        </div>

        <div className="p-4 flex-1 flex flex-col gap-2 overflow-y-auto">
          {navItems.filter(i => i.show).map((item) => {
            const isActive = location === item.href;
            return (
              <Link 
                key={item.href} 
                href={item.href}
                className={cn(
                  "flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-300 font-bold text-sm tracking-wide group",
                  isActive 
                    ? "bg-primary/10 text-primary border border-primary/20 shadow-[inset_0_0_20px_rgba(0,255,255,0.05)]" 
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                )}
              >
                <item.icon className={cn("w-5 h-5", isActive ? "text-primary drop-shadow-[0_0_5px_rgba(0,255,255,0.8)]" : "group-hover:text-primary")} />
                {item.label}
              </Link>
            );
          })}
        </div>

        <div className="p-4 border-t border-border/50 bg-black/20">
          <div className="flex items-center gap-3 mb-4 px-2">
            <img 
              src={`${import.meta.env.BASE_URL}images/avatar-default.png`} 
              alt="Avatar" 
              className="w-10 h-10 rounded-full border border-primary/30 shadow-[0_0_10px_rgba(0,255,255,0.2)] object-cover"
            />
            <div className="overflow-hidden">
              <p className="text-sm font-bold text-foreground truncate">{user.username}</p>
              <p className="text-[10px] uppercase tracking-widest text-primary font-display">{user.role.replace('_', ' ')}</p>
            </div>
          </div>
          <button 
            onClick={logout}
            className="flex items-center gap-2 w-full px-4 py-2 text-sm text-destructive hover:bg-destructive/10 rounded-lg transition-colors font-bold tracking-wide"
          >
            <LogOut className="w-4 h-4" />
            Abandon Quest
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto relative z-10 pb-20 md:pb-0">
        <div className="max-w-6xl mx-auto p-4 md:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
