// The category of a money entry. Fewer choices up front: the six you use most (counted over the
// last four months) and More for the rest. When nothing is picked yet, the category you gave the
// same note before is filled in for you, and the hint says where it came from.
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { isoDate, rankCategories } from "@myapp/core";
import { Chip, Field } from "@/components/ui";
import { useList } from "@/store/records";
import { opens } from "@/theme/motion";

const UP_FRONT = 6;

export function CategoryPicker({ type, cats, value, onChange, guessed }: { type: "expense" | "income"; cats: readonly string[]; value: string; onChange: (c: string) => void; guessed?: boolean }) {
  const money = useList("money");
  const today = isoDate();
  const ranked = useMemo(() => rankCategories(money, type, today, cats), [money, type, today, cats]);
  const [more, setMore] = useState(false);
  const top = ranked.slice(0, UP_FRONT);
  // the one picked stays in view even when it isn't among the six
  const front = value && !top.includes(value) && !more ? [...top, value] : top;
  const rest = ranked.filter((c) => !front.includes(c));
  const chip = (c: string) => (
    <Chip key={c} active={value === c} onClick={() => onChange(c)}>
      {c}
    </Chip>
  );
  return (
    <Field label="Category" hint={guessed && value ? `${value}, from what you called it before` : undefined}>
      <div className="flex flex-wrap gap-1.5" data-testid="categories">
        {front.map(chip)}
        {rest.length > 0 && (
          <Chip onClick={() => setMore((m) => !m)} icon={more ? ChevronUp : ChevronDown}>
            {more ? "Fewer" : `More (${rest.length})`}
          </Chip>
        )}
      </div>
      <AnimatePresence initial={false}>
        {more && rest.length > 0 && (
          <motion.div {...opens} className="overflow-hidden">
            <div className="flex flex-wrap gap-1.5 pt-0.5">{rest.map(chip)}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </Field>
  );
}
