// Keep the checkpoint predictor on the worker that owns its run files.
export function backend(action: string) {
  const training = action === "checkpoint" || action === "training";
  const url =
    (training && process.env.INTERNAL_TRAINING_BACKEND_URL) ||
    process.env.INTERNAL_AI_BACKEND_URL;
  if (!url) {
    if (process.env.NEXT_PUBLIC_SUPABASE_URL)
      throw new Error("Cloud inference endpoint missing");
    return "http://127.0.0.1:8000";
  }
  return url.replace(/\/+$/, "");
}
