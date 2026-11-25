ALTER TABLE "User"
  ADD COLUMN "username" TEXT,
  ADD COLUMN "passwordHash" TEXT,
  ALTER COLUMN "googleId" DROP NOT NULL;

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
