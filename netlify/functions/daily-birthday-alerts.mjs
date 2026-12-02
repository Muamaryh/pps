import { runDailyBirthdayAlerts } from "../../scripts/sendDailyBirthdayAlerts.mjs";

export default async () => {
  await runDailyBirthdayAlerts({ forceRun: false, dryRun: false });
  return new Response("OK", { status: 200 });
};

export const config = {
  // 17:00 UTC = 00:00 WIB setiap hari (tepat tengah malam WIB)
  schedule: "0 17 * * *",
};
