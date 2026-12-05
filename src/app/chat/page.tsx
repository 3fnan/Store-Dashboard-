import type { Metadata } from "next";
import Link from "next/link";
import { Chat } from "@/components/chat/Chat";
import styles from "@/components/chat/chat.module.css";
import { getDatasetDateBounds } from "@/lib/analytics";
import { getStoreDataset } from "@/lib/dashboard/dataset";
import { formatRange } from "@/lib/dashboard/format";

export const metadata: Metadata = {
  title: "Ask the store · Store analytics",
  description: "Ask questions about sales, returns and customers and get charts back.",
};

export default function Page() {
  const bounds = getDatasetDateBounds(getStoreDataset().records);
  return (
    <main className={styles.root}>
      <header className={styles.pageHeader}>
        <h1>Ask the store</h1>
        <Link href="/" className={styles.back}>
          ← Dashboard
        </Link>
      </header>
      {bounds && <p className={`${styles.dataNote} ${styles.muted}`}>Store order history, {formatRange(bounds.startDate, bounds.endDate)}.</p>}
      <Chat />
    </main>
  );
}
