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
      const res = await registerMutation.mutateAsync({ data });
      // Pass email via query string for the verify page
      setLocation(`/verify?email=${encodeURIComponent(data.email)}&dev_otp=${res.otp || ''}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to join.");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden">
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
          <h1 className="text-3xl font-display glow-text-accent text-center">Join Guild</h1>
          <p className="text-muted-foreground mt-2 text-sm tracking-widest uppercase text-center">Pledge your allegiance</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {error && (
            <div className="p-3 border border-destructive/50 bg-destructive/10 text-destructive text-sm rounded-md text-center">
              {error}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold ml-1">Hero Name</label>
            <input 
              {...registerField("username")}
              type="text" 
              className="rpg-input"
              placeholder="Aragorn"
            />
            {errors.username && <p className="text-destructive text-xs ml-1">{errors.username.message}</p>}
          </div>
          
          <div className="space-y-1">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold ml-1">Email Scroll</label>
            <input 
              {...registerField("email")}
              type="email" 
              className="rpg-input"
              placeholder="hero@guild.com"
            />
            {errors.email && <p className="text-destructive text-xs ml-1">{errors.email.message}</p>}
          </div>

          <div className="space-y-1">
            <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold ml-1">Secret Word</label>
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
            className="rpg-button w-full flex justify-center items-center h-12 text-accent border-accent/50 hover:bg-accent/10"
            style={{ boxShadow: '0 0 15px rgba(255, 215, 0, 0.1)' }}
          >
            {registerMutation.isPending ? <Loader2 className="animate-spin" /> : "Sign the Pact"}
          </button>
        </form>

        <div className="mt-6 text-center">
          <p className="text-sm text-muted-foreground">
            Already sworn in? <Link href="/login" className="text-accent hover:text-accent/80 font-bold transition-colors">Return</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
