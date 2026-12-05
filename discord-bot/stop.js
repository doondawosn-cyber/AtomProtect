// discord-bot/stop.js — stops the running bot (found via its single-instance lock port).
const net = require("net");

const LOCK_PORT = Number(process.env.AEROBOT_LOCK_PORT) || 47813;

const sock = net.connect(LOCK_PORT, "127.0.0.1");
let buf = "";
sock.setTimeout(1500, () => sock.destroy());
sock.on("data", (d) => (buf += d));
sock.on("error", () => {
  console.log("[AeroBot] The bot is not running.");
});
sock.on("close", (hadError) => {
  if (hadError) return;
  const pid = Number(buf);
  if (!pid) {
    console.log(`[AeroBot] Something is using port ${LOCK_PORT} but it isn't the bot. Nothing stopped.`);
    return;
  }
  try {
    process.kill(pid);
    console.log(`[AeroBot] Stopped the bot (PID ${pid}).`);
  } catch (err) {
    console.error(`[AeroBot] Could not stop PID ${pid}: ${err.message}`);
    process.exitCode = 1;
  }
});
