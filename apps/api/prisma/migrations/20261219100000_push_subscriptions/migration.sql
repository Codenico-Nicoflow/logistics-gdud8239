-- Devices that agreed to receive push notifications (a home-screen iPhone app, a desktop browser). Unique per
-- user and endpoint, not per endpoint alone: a platform admin's stand-in in another battalion is another user,
-- and the same phone may register for both.
CREATE TABLE "push_subscriptions" (
    "id" TEXT NOT NULL,
    "battalion_id" TEXT NOT NULL DEFAULT current_battalion_id(),
    "user_id" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "push_subscriptions_user_id_endpoint_key" ON "push_subscriptions"("user_id", "endpoint");
CREATE INDEX "push_subscriptions_battalion_id_user_id_idx" ON "push_subscriptions"("battalion_id", "user_id");

ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_battalion_id_fkey" FOREIGN KEY ("battalion_id") REFERENCES "battalions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "push_subscriptions" USING ("battalion_id" = current_battalion_id()) WITH CHECK ("battalion_id" = current_battalion_id());
