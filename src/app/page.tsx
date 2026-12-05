import Link from "next/link";
import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import styles from "@/components/dashboard/dashboard.module.css";

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <main className={styles.root}>
      <header className={styles.pageHeader}>
        <h1>Store analytics</h1>
        <nav className={styles.headerActions}>
          <a href="/api/analytics" className={styles.apiLink}>
            JSON API
          </a>
          <Link href="/chat" className={styles.chatButton}>
            Ask a question
          </Link>
        </nav>
      </header>
      <Suspense fallback={<p className={styles.loading}>Loading report…</p>}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
