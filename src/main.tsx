import { createRoot } from "react-dom/client";
// The app's fonts, packed into the build so they show without an internet connection:
// Hanken Grotesk for headings and headline figures, Encode Sans for text, tables and forms,
// Source Code Pro for CNIC, phone and cheque numbers and the circular's fields.
import "@fontsource/hanken-grotesk/600.css";
import "@fontsource/hanken-grotesk/700.css";
import "@fontsource/encode-sans/400.css";
import "@fontsource/encode-sans/500.css";
import "@fontsource/encode-sans/600.css";
import "@fontsource/encode-sans/700.css";
import "@fontsource/source-code-pro/500.css";
import App from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
