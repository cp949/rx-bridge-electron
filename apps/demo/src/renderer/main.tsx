// Renderer 진입점. bridge API를 만든 뒤 창 역할에 맞는 화면을 렌더링한다.
import { createRoot } from "react-dom/client";
import type { AppBridge } from "../bridge/contract.js";
import { MainMonitorApp, SensorMonitorApp } from "./App.js";
import { createRendererApi } from "@cp949/rx-bridge-electron/renderer";

// 최상위 await: 핸드셰이크가 끝난 뒤에 화면을 그린다.
const api = await createRendererApi<AppBridge>();

// Main이 URL 쿼리(`?role=`)로 넘긴 창 역할. `monitor`가 아니면 제어 화면을 쓴다.
const role = new URLSearchParams(window.location.search).get("role");
createRoot(document.getElementById("root")!).render(
  role === "monitor" ? (
    <SensorMonitorApp api={api} />
  ) : (
    <MainMonitorApp api={api} />
  ),
);
