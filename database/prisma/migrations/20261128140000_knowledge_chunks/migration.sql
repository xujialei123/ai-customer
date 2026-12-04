-- 发布后才写入片段。草稿版本没有行，检索只读 searchable = true。

CREATE TABLE "knowledge_chunks" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "body_text" TEXT NOT NULL,
    "searchable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "knowledge_chunks_version_id_seq_key" ON "knowledge_chunks"("version_id", "seq");

CREATE INDEX "knowledge_chunks_searchable_idx" ON "knowledge_chunks"("searchable");

ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "knowledge_document_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
