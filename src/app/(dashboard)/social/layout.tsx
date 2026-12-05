import { SocialNav } from '@/components/social/social-nav';

export default function SocialLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <SocialNav />
      {children}
    </div>
  );
}
