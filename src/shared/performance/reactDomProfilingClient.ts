// Production-only react-dom/client alias target: keep React Profiler commit timings enabled in real pressure tests.
import ReactDOM from "react-dom/profiling"

export default ReactDOM
export { createRoot, hydrateRoot } from "react-dom/profiling"
