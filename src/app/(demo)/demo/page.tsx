import type { Metadata } from "next";
import { MarketView } from "@/components/market-view";

export const metadata: Metadata = { title: "任务大厅" };

/* 演示任务大厅: 与正式大厅共用视图, 数据由演示提供者注入。作者: XiKeOx */
export default function DemoMarketPage() {
  return <MarketView />;
}
