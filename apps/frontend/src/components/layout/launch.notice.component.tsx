import { getT } from '@gitroom/react/translation/get.translation.service.backend';

// "Launching soon" strip shown at the top of the public pages (sign-in,
// sign-up, legal pages) while LAUNCH_NOTICE=true
export async function LaunchNotice() {
  if (process.env.LAUNCH_NOTICE !== 'true') {
    return null;
  }
  const t = await getT();
  return (
    <div
      role="note"
      className="w-full bg-[#612BD3] text-white text-center text-[14px] font-[500] px-[16px] py-[8px]"
    >
      {t('launch_notice', 'Launching soon: {{brand}} opens very soon.')}
    </div>
  );
}
