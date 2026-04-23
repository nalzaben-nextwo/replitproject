import React, { useState } from "react";
import { useLocation, Link } from "wouter";
import { useRegister } from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth-context";

const registerSchema = z.object({
  username: z.string().min(3, "Username needs at least 3 characters"),
  email: z.string().email(),
  password: z.string().min(6, "Password needs at least 6 characters"),
});

export function Register() {
  const [, setLocation] = useLocation();
  const { user, isLoading } = useAuth();
  const registerMutation = useRegister();
  const [error, setError] = useState("");

  const { register: registerField, handleSubmit, formState: { errors } } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
  });

  if (!isLoading && user) {
    setLocation("/");
    return null;
  }

  const onSubmit = async (data: z.infer<typeof registerSchema>) => {
    try {
      setError("");
      const result = await registerMutation.mutateAsync({ data });
      const params = new URLSearchParams({ email: data.email });
      if (result.otp) params.set("dev_otp", result.otp);
      setLocation(`/verify?${params.toString()}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden bg-background">
      <div className="absolute inset-0 z-0">
        <div className="absolute inset-0 bg-gradient-to-br from-accent/[0.04] via-transparent to-primary/[0.03]" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-accent/[0.06] rounded-full blur-[120px]" />
      </div>

      <div className="rpg-panel w-full max-w-md p-8 z-10 m-4 backdrop-blur-sm bg-card/90">
        <div className="flex flex-col items-center mb-8">
          <h1 className="text-3xl font-display text-center text-foreground">Create Account</h1>
          <p className="text-muted-foreground mt-2 text-sm tracking-wide text-center">Join the Nextwo platform</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <div className="p-3 border border-destructive/50 bg-destructive/10 text-destructive text-sm rounded-lg text-center">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold ml-1">Full Name</label>
            <input 
              {...registerField("username")}
              type="text" 
              className="rpg-input"
              placeholder="John Doe"
            />
            {errors.username && <p className="text-destructive text-xs ml-1">{errors.username.message}</p>}
          </div>
          
          <div className="space-y-1.5">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold ml-1">Email</label>
            <input 
              {...registerField("email")}
              type="email" 
              className="rpg-input"
              placeholder="you@nextwo.com"
            />
            {errors.email && <p className="text-destructive text-xs ml-1">{errors.email.message}</p>}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-semibold ml-1">Password</label>
            <input 
              {...registerField("password")}
              type="password" 
              className="rpg-input"
              placeholder="••••••••"
            />
            {errors.password && <p className="text-destructive text-xs ml-1">{errors.password.message}</p>}
          </div>

          <button 
            type="submit" 
            disabled={registerMutation.isPending}
            className="rpg-button rpg-button-primary w-full flex justify-center items-center h-12"
          >
            {registerMutation.isPending ? <Loader2 className="animate-spin" /> : "Create Account"}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-sm text-muted-foreground">
            Already have an account? <Link href="/login" className="text-primary hover:text-primary/80 font-semibold transition-colors">Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
