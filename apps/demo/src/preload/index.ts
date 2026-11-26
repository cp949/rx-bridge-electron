// Renderer가 쓸 bridge transport를 main world에 노출하는 preload 진입점.
import { exposeBridgeInMainWorld } from "@cp949/rx-bridge-electron/preload";

exposeBridgeInMainWorld();
