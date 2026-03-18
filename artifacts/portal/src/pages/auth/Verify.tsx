import React, { useState } from "react";
import { useLocation } from "wouter";
import { useVerifyOtp } from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";

const verifySchema = z.object({
  code: z.string().min(1, "Code is required"),
});

export function Verify() {
  const [location, setLocation] = useLocation();
  const searchParams = new URLSearchParams(window.location.search);
  const email = searchParams.get("email") || "";
  const devOtp = searchParams.get("dev_otp");
  
  const verifyMutation = useVerifyOtp();
  const [error, setError] = useState("");

  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof verifySchema>>({
    resolver: zodResolver(verifySchema),
  });

  if (!email) {
    setLocation("/login");
    return null;
  }

  const onSubmit = async (data: z.infer<typeof verifySchema>) => {
    try {
      setError("");
      await verifyMutation.mutateAsync({ data: { email, code: data.code } });
      window.location.href = import.meta.env.BASE_URL;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid magic code.");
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
        <div className="flex flex-col items-center mb-8 text-center">
          <h1 className="text-3xl font-display glow-text-primary">Seal the Bond</h1>
          <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
            A raven was sent to <span className="text-foreground font-bold">{email}</span>.
            <br/>Speak the magic words to enter.
          </p>
          {devOtp && (
            <div className="mt-4 p-3 border border-accent/30 bg-accent/5 rounded-md text-xs">
              <p className="text-muted-foreground uppercase tracking-widest font-bold mb-1">Developer Insight</p>
              <p className="text-accent font-mono text-lg tracking-widest">{devOtp}</p>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          {error && (
            <div className="p-3 border border-destructive/50 bg-destructive/10 text-destructive text-sm rounded-md text-center">
              {error}
            </div>
          )}
          
          <div className="space-y-2">
            <input 
              {...register("code")}
              type="text" 
              className="rpg-input text-center text-2xl tracking-[0.5em] font-mono py-4"
              placeholder="••••••"
              autoComplete="off"
            />
            {errors.code && <p className="text-destructive text-xs text-center">{errors.code.message}</p>}
          </div>

          <button 
            type="submit" 
            disabled={verifyMutation.isPending}
            className="rpg-button rpg-button-primary w-full flex justify-center items-center h-12"
          >
            {verifyMutation.isPending ? <Loader2 className="animate-spin" /> : "Awaken"}
          </button>
        </form>
      </div>
    </div>
  );
}
