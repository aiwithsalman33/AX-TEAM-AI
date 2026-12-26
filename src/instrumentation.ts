export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  const { runMaintenance } = await import("@/db/client");
  const run = () => runMaintenance().catch((error) => console.error("Maintenance failed", error));
  void run();
  setInterval(run, 10 * 60 * 1000).unref();
}
