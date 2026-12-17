// A row with Kubai icons, for e2e/tap.test.tsx.
import { mount, Scroll } from "nsh";
import { Kubai, Row, Section } from "../src/ui";

mount(() => (
  <Scroll class="flex-1 bg-background" contentClass="gap-4 pt-24">
    <Section>
      <Row testID="row-settings" title="设置" left={<Kubai name="settings" size={64} />} onPress={() => {}} />
      <Row testID="row-radar" title="测试线路" left={<Kubai name="radar" size={64} />} onPress={() => {}} last />
    </Section>
  </Scroll>
));
