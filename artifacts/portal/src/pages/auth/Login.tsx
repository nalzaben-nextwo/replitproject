import React, { useState } from "react";
import { useLocation, Link } from "wouter";
import { useLogin } from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth-context";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, "Password is required"),
});

export function Login() {
  const [, setLocation] = useLocation();
  const { user, isLoading } = useAuth();
  const loginMutation = useLogin();
  const [error, setError] = useState("");

  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });

  // Redirect if already logged in
  if (!isLoading && user) {
    setLocation("/");
    return null;
  }

  const onSubmit = async (data: z.infer<typeof loginSchema>) => {
    try {
      setError("");
      await loginMutation.mutateAsync({ data });
      // reload page to trigger auth context refresh
      window.location.href = import.meta.env.BASE_URL;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to enter the realm.");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden">
      {/* Background Image */}
      <div className="absolute inset-0 z-0">
        <img 
          src={`${import.meta.env.BASE_URL}images/hero-bg.png`}
          alt="Dark Fantasy Hall" 
          className="w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
      </div>

      <div className="rpg-panel w-full max-w-md p-8 z-10 m-4 backdrop-blur-sm bg-card/80">
        <div className="flex flex-col items-center mb-8">
          <img 
            src={`${import.meta.env.BASE_URL}images/logo.png`} 
            alt="Logo" 
            className="w-20 h-20 mb-4 drop-shadow-[0_0_15px_rgba(0,255,255,0.6)]"
          />
          <h1 className="text-3xl font-display glow-text-primary text-center">Nexus Portal</h1>
          <p className="text-muted-foreground mt-2 text-sm tracking-widest uppercase">Enter your credentials</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          {error && (
            <div className="p-3 border border-destructive/50 bg-destructive/10 text-destructive text-sm rounded-md text-center">
              {error}
            </div>
          )}
          
          <div className="space-y-2">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold ml-1">Email Scroll</label>
            <input 
              {...register("email")}
              type="email" 
              className="rpg-input"
              placeholder="mage@guild.com"
            />
            {errors.email && <p className="text-destructive text-xs mt-1 ml-1">{errors.email.message}</p>}
          </div>

          <div className="space-y-2">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold ml-1">Secret Word</label>
            <input 
              {...register("password")}
              type="password" 
              className="rpg-input"
              placeholder="••••••••"
            />
            {errors.password && <p className="text-destructive text-xs mt-1 ml-1">{errors.password.message}</p>}
          </div>

          <button 
            type="submit" 
            disabled={loginMutation.isPending}
            className="rpg-button rpg-button-primary w-full flex justify-center items-center h-12"
          >
            {loginMutation.isPending ? <Loader2 className="animate-spin" /> : "Enter Realm"}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-sm text-muted-foreground">
            A new recruit? <Link href="/register" className="text-primary hover:text-primary/80 font-bold transition-colors">Join the Guild</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
