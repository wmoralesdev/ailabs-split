import { Outlet, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/r/$code/check")({
  component: CheckLayout,
})

function CheckLayout() {
  return <Outlet />
}
