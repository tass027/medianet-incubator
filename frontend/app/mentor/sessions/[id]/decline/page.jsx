import SessionDecision from '@/app/components/mentor/SessionDecision';

export default async function Page({ params }) {
  const { id } = await params;
  return <SessionDecision sessionId={id} choice="decline" />;
}
