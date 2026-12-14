# Keep awake

A Cloudflare Worker with a cron trigger that pings the two free Render servers (model and stirrups) every 10 minutes,
07:00-18:59 UTC (08:00-19:59 in Barcelona in winter), Monday to Friday. Render's free plan sleeps a server after
15 minutes without requests, and waking it takes about a minute; this keeps both awake during working hours, so a
check on site does not start with that wait. Each photo still takes 20-40 s on the free CPU.

Hours are limited to stay inside Render's 750 free hours a month: 2 servers x 12 h x ~22 days = ~530 h.

Deploy: `cd 05_keep_awake && npx wrangler deploy`. Open the worker's address to ping once and see both servers' status.
Change the hours in `wrangler.toml` (`crons`); remove it with `npx wrangler delete`.
