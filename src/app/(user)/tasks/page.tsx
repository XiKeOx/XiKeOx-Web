import type { Metadata } from "next";
import { MarketView } from "@/components/market-view";
export const metadata: Metadata = { title: "任务大厅" };
export default function TasksPage() { return <MarketView />; }
