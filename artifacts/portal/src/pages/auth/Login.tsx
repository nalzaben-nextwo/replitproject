import React, { useState, useEffect } from "react";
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

  useEffect(() => {
    if (!isLoading && user) {
      setLocation("/");
    }
  }, [user, isLoading, setLocation]);

  const onSubmit = async (data: z.infer<typeof loginSchema>) => {
    try {
      setError("");
      await loginMutation.mutateAsync({ data });
      window.location.href = import.meta.env.BASE_URL;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed. Please try again.");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden bg-background">
      <div className="absolute inset-0 z-0">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.04] via-transparent to-accent/[0.03]" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-primary/[0.06] rounded-full blur-[120px]" />
      </div>

      <div className="rpg-panel w-full max-w-md p-8 z-10 m-4 backdrop-blur-sm bg-card/90">
        <div className="flex flex-col items-center mb-8">
          <img 
            src={`${import.meta.env.BASE_URL}images/nextwo-logo.jpg`} 
            alt="Nextwo" 
            className="w-20 h-20 mb-5 rounded-2xl shadow-lg"
          />
          <h1 className="text-3xl font-display text-center">
            <span className="text-primary">Nex</span><span className="text-secondary">two</span> <span className="text-foreground">Portal</span>
          </h1>
          <p className="text-muted-foreground mt-2 text-sm tracking-wide">Sign in to your account</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {new URLSearchParams(window.location.search).get("registered") && (
            <div className="p-3 border border-green-500/30 bg-green-500/10 text-green-400 text-sm rounded-lg text-center">
              Account created successfully. You can now sign in.
            </div>
          )}
          {error && (
            <div className="p-3 border border-destructive/50 bg-destructive/10 text-destructive text-sm rounded-lg text-center">
              {error}
            </div>
          )}
          
          <div className="space-y-1.5">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold ml-1">Email</label>
            <input 
              {...register("email")}
              type="email" 
              className="rpg-input"
              placeholder="you@nextwo.com"
            />
            {errors.email && <p className="text-destructive text-xs mt-1 ml-1">{errors.email.message}</p>}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold ml-1">Password</label>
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
            {loginMutation.isPending ? <Loader2 className="animate-spin" /> : "Sign In"}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-sm text-muted-foreground">
            New here? <Link href="/register" className="text-primary hover:text-primary/80 font-semibold transition-colors">Create Account</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
