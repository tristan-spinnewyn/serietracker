-- DropForeignKey
ALTER TABLE "ListItem" DROP CONSTRAINT "ListItem_addedById_fkey";

-- DropForeignKey
ALTER TABLE "Session" DROP CONSTRAINT "Session_userId_fkey";

-- DropIndex
DROP INDEX "Episode_seasonId_idx";

-- DropIndex
DROP INDEX "ListItem_listId_idx";

-- DropIndex
DROP INDEX "ListMember_listId_idx";

-- DropIndex
DROP INDEX "Notification_userId_idx";

-- DropIndex
DROP INDEX "Season_showId_idx";

-- DropIndex
DROP INDEX "Show_anilistId_idx";

-- DropIndex
DROP INDEX "Show_tmdbId_idx";

-- DropIndex
DROP INDEX "ShowRelation_fromShowId_idx";

-- DropIndex
DROP INDEX "User_email_idx";

-- DropIndex
DROP INDEX "UserEpisode_userId_idx";

-- DropIndex
DROP INDEX "UserShow_userId_idx";

-- DropTable
DROP TABLE "Session";

-- AddForeignKey
ALTER TABLE "SharedList" ADD CONSTRAINT "SharedList_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListItem" ADD CONSTRAINT "ListItem_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
