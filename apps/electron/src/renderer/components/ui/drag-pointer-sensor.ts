import { PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom'

export const dragPointerSensor = PointerSensor.configure({
  activationConstraints: [new PointerActivationConstraints.Distance({ value: 5 })],
  preventActivation: event => event.target instanceof Element && !!event.target.closest('[data-no-dnd="true"]'),
})
