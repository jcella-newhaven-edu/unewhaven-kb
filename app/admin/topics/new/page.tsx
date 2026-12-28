import { listManagedTopics } from "@/lib/admin/topics";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import TopicForm from "../editor";

export default function NewAdminTopic() {
  return (
    <AdminPage>
      <AdminGate section="topics" render={async () => {
        const topics = await listManagedTopics();
        return (
          <>
            <AdminHeader title="New topic">
              <AdminBackLink section="topics" />
            </AdminHeader>
            <TopicForm parentTopics={topics.filter((topic) => !topic.parentSlug)} />
          </>
        );
      }} />
    </AdminPage>
  );
}
