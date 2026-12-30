import { useEffect, useRef } from 'react';
import { api } from '../api/client';
import { LoginDesk } from '../components/account/LoginDesk';
import { PasswordForm } from '../components/account/PasswordForm';
import { Desk } from '../components/ops/Desk';
import { seenAtDesk, useDesk } from '../components/ops/deskStore.ts';
import { StageHeader } from '../components/shell/StageHeader';
import { Waiting } from '../components/ui/Notes';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';
import { setUser, useSession } from '../utils/session';
import '../components/ops/desk.css';

/** The official desk: visitors find the login and what the desk is for, officials their cases. */
export default function OpsStage() {
  const { apiOnline } = useWorkspace();
  const { user, ready } = useSession();
  const { ended } = useDesk();
  const working = !!user && !user.must_change_password;

  useEffect(() => {
    if (ready) seenAtDesk(user?.id ?? null);
  }, [ready, user?.id]);

  // the page was opened while the server was away: once it answers, ask again who is logged in
  const wasAway = useRef(false);
  useEffect(() => {
    if (apiOnline === false) wasAway.current = true;
    else if (apiOnline && wasAway.current) {
      wasAway.current = false;
      if (!user) void api.me().then((answer) => setUser(answer.user), () => {});
    }
  }, [apiOnline, user]);

  return (
    <>
      <StageHeader
        title={say('Official desk', 'কর্মকর্তার ডেস্ক')}
        intro={
          working
            ? say('Who goes to look, what they found, and how it ended.', 'কে দেখতে যাবেন, কী পেলেন, শেষে কী হলো।')
            : say('Here officials follow up what the satellites mark and what people report.', 'স্যাটেলাইট যা চিহ্নিত করে আর মানুষ যা জানায়, কর্মকর্তারা এখানে তার খোঁজ রাখেন।')
        }
        place={working}
      />
      {/* above the picture of the head, which reaches down behind the first lines */}
      <div className="relative">
        {!ready ? (
          <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
            <Waiting />
          </div>
        ) : !user ? (
          <LoginDesk ended={ended} />
        ) : user.must_change_password ? (
          <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
            <section aria-labelledby="own-password" className="desk-rule max-w-md pt-7">
              <h2 id="own-password" className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam">
                {say('Choose your own password', 'নিজের পাসওয়ার্ড দিন')}
              </h2>
              <p className="mb-6 mt-3 text-sm leading-relaxed text-mist">
                {say(`Welcome, ${user.name}. The desk opens as soon as you have a password that only you know.`, `স্বাগতম, ${user.name}। শুধু আপনি জানেন এমন একটি পাসওয়ার্ড দিলেই ডেস্ক খুলবে।`)}
              </p>
              <PasswordForm user={user} />
            </section>
          </div>
        ) : (
          <Desk user={user} />
        )}
      </div>
    </>
  );
}
