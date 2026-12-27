ALTER TYPE "public"."task_status" ADD VALUE 'backlog' BEFORE 'todo';--> statement-breakpoint
ALTER TYPE "public"."task_status" ADD VALUE 'in_review' BEFORE 'completed';--> statement-breakpoint
ALTER TYPE "public"."task_type" ADD VALUE 'story';--> statement-breakpoint
ALTER TYPE "public"."task_type" ADD VALUE 'bug';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "number" integer NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "tasks_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1);--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_number" ON "tasks" USING btree ("number");