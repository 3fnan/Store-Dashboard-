import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import styles from "@/components/dashboard/dashboard.module.css";

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <main className={styles.root}>
      <header className={styles.pageHeader}>
        <h1>Store analytics</h1>
        <a href="/api/analytics" className={styles.apiLink}>
          JSON API
        </a>
      </header>
      <Suspense fallback={<p className={styles.loading}>Loading report…</p>}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
