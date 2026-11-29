import CompanionPage from "./companion/page"
import TasksPage from "./tasks/page"

export default async function Home(props: Parameters<typeof TasksPage>[0]) {
  // Bookmarked task links and channel notifications still open their original task.
  return (await props.searchParams).task !== undefined ? (
    <TasksPage {...props} />
  ) : (
    <CompanionPage />
  )
}
