import { navigate, routes } from './navigate';

export function openDecisionModelSettings() {
  navigate(routes.view.settings('decisions'));
}
