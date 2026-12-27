-- CreateEnum
CREATE TYPE "GroupOrderStatus" AS ENUM ('OPEN', 'PLACED', 'CANCELLED');

-- DropIndex
DROP INDEX "dishes_allergens_gin";

-- DropIndex
DROP INDEX "dishes_may_contain_allergens_gin";

-- DropIndex
DROP INDEX "restaurants_cuisine_gin";

-- CreateTable
CREATE TABLE "group_orders" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "host_user_id" UUID NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "status" "GroupOrderStatus" NOT NULL DEFAULT 'OPEN',
    "order_id" UUID,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_order_members" (
    "id" UUID NOT NULL,
    "group_order_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_order_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_order_items" (
    "id" UUID NOT NULL,
    "group_order_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "dish_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_memory_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "favorite_dishes" JSONB NOT NULL DEFAULT '[]',
    "favorite_restaurants" JSONB NOT NULL DEFAULT '[]',
    "preferred_cuisines" JSONB NOT NULL DEFAULT '[]',
    "mentioned_cravings" JSONB NOT NULL DEFAULT '[]',
    "conversation_count" INTEGER NOT NULL DEFAULT 0,
    "last_conversation_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_memory_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "group_orders_code_key" ON "group_orders"("code");

-- CreateIndex
CREATE UNIQUE INDEX "group_orders_order_id_key" ON "group_orders"("order_id");

-- CreateIndex
CREATE INDEX "group_orders_host_user_id_status_idx" ON "group_orders"("host_user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "group_order_members_group_order_id_name_key" ON "group_order_members"("group_order_id", "name");

-- CreateIndex
CREATE INDEX "group_order_items_group_order_id_idx" ON "group_order_items"("group_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_order_items_member_id_dish_id_key" ON "group_order_items"("member_id", "dish_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_memory_profiles_user_id_key" ON "user_memory_profiles"("user_id");

-- AddForeignKey
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_host_user_id_fkey" FOREIGN KEY ("host_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_members" ADD CONSTRAINT "group_order_members_group_order_id_fkey" FOREIGN KEY ("group_order_id") REFERENCES "group_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_group_order_id_fkey" FOREIGN KEY ("group_order_id") REFERENCES "group_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "group_order_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_memory_profiles" ADD CONSTRAINT "user_memory_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
