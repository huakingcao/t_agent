/** Installed apps launch normally; source experiments remain explicitly isolated. */
export function validateDesktopLaunch({packaged,argv,platform,display}) {
  if(packaged)return;
  if(!argv.includes('--architecture-prototype'))throw new Error('Source development requires explicit --architecture-prototype mode');
  if(platform==='linux'&&!/^:(9[5-9])$/.test(display||''))throw new Error('Development UI must use an isolated test display');
}
