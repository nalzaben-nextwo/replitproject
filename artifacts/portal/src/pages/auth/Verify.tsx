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
      setError(err instanceof Error ? err.message : "Invalid verification code.");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden bg-background">
      <div className="absolute inset-0 z-0">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.04] via-transparent to-accent/[0.03]" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-primary/[0.06] rounded-full blur-[120px]" />
      </div>

      <div className="rpg-panel w-full max-w-md p-8 z-10 m-4 backdrop-blur-sm bg-card/90">
        <div className="flex flex-col items-center mb-8 text-center">
          <h1 className="text-3xl font-display text-foreground">Verify Email</h1>
          <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
            A verification code was sent to <span className="text-foreground font-semibold">{email}</span>.
            <br/>Enter it below to complete registration.
          </p>
          {devOtp && (
            <div className="mt-4 p-3 border border-primary/20 bg-primary/5 rounded-lg text-xs">
              <p className="text-muted-foreground uppercase tracking-widest font-semibold mb-1">Dev Mode Code</p>
              <p className="text-primary font-mono text-lg tracking-widest">{devOtp}</p>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          {error && (
            <div className="p-3 border border-destructive/50 bg-destructive/10 text-destructive text-sm rounded-lg text-center">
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
            {verifyMutation.isPending ? <Loader2 className="animate-spin" /> : "Verify"}
          </button>
        </form>
      </div>
    </div>
  );
}
