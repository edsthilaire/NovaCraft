import { registerLoaderInstallerIpc } from './loader-installer';
import { registerModManagerIpc } from './mod-manager';
import { registerModpackManagerIpc } from './modpack-manager';

export { registerLoaderInstallerIpc, registerModManagerIpc, registerModpackManagerIpc };

export function registerModsIpc(): void {
  registerLoaderInstallerIpc();
  registerModManagerIpc();
  registerModpackManagerIpc();
}

