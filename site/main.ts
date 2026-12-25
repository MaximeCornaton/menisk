import { speak } from "./home.ts";
import { carry } from "./kit/transition.ts";
import { first, onReturn } from "./language.ts";
import { lightNow, shine } from "./light.ts";
import { isWritten } from "./pages.ts";
import { drawSurface } from "./sections/surface.ts";

shine(lightNow());
drawSurface();
carry("scene", isWritten);
speak(first());
onReturn(speak);
