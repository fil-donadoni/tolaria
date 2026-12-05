// Shared form controls (PRD #11621 §I, issue #11623): select, switch,
// slider, radio group and tabs — the shadcn (base-ui flavour) components on
// project tokens, in the FORM the owner ruled on in the component gallery
// (issue #11664, row H) and today's look. Every declared variant and state is
// a live specimen, so `check:ui` measures them with the rest of the census.
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Section, Specimen } from "./lib";

const FORMATS = {
    "old-school": "Old School",
    premodern: "Premodern",
    modern: "Modern",
    cube: "Cube",
} as const;

export function FormControlsSection() {
    return (
        <Section
            id="form-controls"
            index="20"
            title="Form controls"
            blurb="The shared accessible controls (row H of the component gallery): the select is a FIELD that opens the one menu row; the switch stays ivory when on; radios for one choice among a few; tabs for real tabs only — a pill choice is the segmented control. base-ui supplies keyboard, focus and roles; colour is ours."
        >
            <Specimen
                tone="next"
                label="Select — value, placeholder, disabled"
                note="Opens below the field on click, Enter, Space or ArrowDown; the chosen option carries the check on the right."
            >
                <div className="flex flex-wrap items-center gap-3">
                    <div className="w-52">
                        <Select items={FORMATS} defaultValue="premodern">
                            <SelectTrigger aria-label="Format">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    <SelectLabel>Constructed</SelectLabel>
                                    <SelectItem value="old-school">
                                        Old School
                                    </SelectItem>
                                    <SelectItem value="premodern">
                                        Premodern
                                    </SelectItem>
                                    <SelectItem value="modern">
                                        Modern
                                    </SelectItem>
                                </SelectGroup>
                                <SelectSeparator />
                                <SelectGroup>
                                    <SelectLabel>Limited</SelectLabel>
                                    <SelectItem value="cube">Cube</SelectItem>
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="w-52">
                        <Select items={FORMATS}>
                            <SelectTrigger aria-label="Format, nothing chosen">
                                <SelectValue placeholder="Choose a format" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="old-school">
                                    Old School
                                </SelectItem>
                                <SelectItem value="modern">Modern</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="w-52">
                        <Select items={FORMATS} defaultValue="cube" disabled>
                            <SelectTrigger aria-label="Format, disabled">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="cube">Cube</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            </Specimen>
            <Specimen
                tone="next"
                label="Switch — off, on, disabled off, disabled on"
            >
                <div className="flex flex-wrap items-center gap-5 text-sm">
                    <label className="flex items-center gap-2">
                        <Switch /> Auto-pass
                    </label>
                    <label className="flex items-center gap-2">
                        <Switch defaultChecked /> Show presets
                    </label>
                    <label className="flex items-center gap-2 text-text-disabled">
                        <Switch disabled /> Locked off
                    </label>
                    <label className="flex items-center gap-2 text-text-disabled">
                        <Switch disabled defaultChecked /> Locked on
                    </label>
                </div>
            </Specimen>
            <Specimen
                tone="next"
                label="Slider — one value, a range, disabled"
                note="Arrows, PageUp / PageDown, Home / End step the focused knob."
            >
                <div className="flex max-w-sm flex-col gap-4">
                    <Slider defaultValue={40} aria-label="Card size" />
                    <Slider
                        defaultValue={[2, 5]}
                        min={0}
                        max={8}
                        aria-label="Mana value range"
                    />
                    <Slider
                        defaultValue={60}
                        disabled
                        aria-label="Card size, disabled"
                    />
                </div>
            </Specimen>
            <Specimen
                tone="next"
                label="Radio group — vertical, horizontal, disabled"
            >
                <div className="flex flex-wrap gap-8 text-sm">
                    <RadioGroup defaultValue="bo1" aria-label="Match length">
                        <label className="flex items-center gap-2">
                            <RadioGroupItem value="bo1" /> Best of one
                        </label>
                        <label className="flex items-center gap-2">
                            <RadioGroupItem value="bo3" /> Best of three
                        </label>
                    </RadioGroup>
                    <RadioGroup
                        defaultValue="play"
                        className="flex-row gap-4"
                        aria-label="Who goes first"
                    >
                        <label className="flex items-center gap-2">
                            <RadioGroupItem value="play" /> Play
                        </label>
                        <label className="flex items-center gap-2">
                            <RadioGroupItem value="draw" /> Draw
                        </label>
                    </RadioGroup>
                    <RadioGroup
                        defaultValue="on"
                        disabled
                        aria-label="Locked choice"
                        className="text-text-disabled"
                    >
                        <label className="flex items-center gap-2">
                            <RadioGroupItem value="on" /> Chosen, disabled
                        </label>
                        <label className="flex items-center gap-2">
                            <RadioGroupItem value="off" /> Not chosen, disabled
                        </label>
                    </RadioGroup>
                </div>
            </Specimen>
            <Specimen
                tone="next"
                label="Tabs — horizontal with a disabled tab, vertical"
                note="ArrowLeft / ArrowRight (Up / Down when vertical), Home / End move and activate."
            >
                <div className="flex flex-col gap-6">
                    <Tabs defaultValue="decks">
                        <TabsList>
                            <TabsTrigger value="decks">Decks</TabsTrigger>
                            <TabsTrigger value="events">Events</TabsTrigger>
                            <TabsTrigger value="history">History</TabsTrigger>
                            <TabsTrigger value="archive" disabled>
                                Archive
                            </TabsTrigger>
                        </TabsList>
                        <TabsContent value="decks">Your decks.</TabsContent>
                        <TabsContent value="events">
                            Upcoming events.
                        </TabsContent>
                        <TabsContent value="history">Past matches.</TabsContent>
                        <TabsContent value="archive">
                            Archived decks.
                        </TabsContent>
                    </Tabs>
                    <Tabs defaultValue="general" orientation="vertical">
                        <TabsList>
                            <TabsTrigger value="general">General</TabsTrigger>
                            <TabsTrigger value="board">Board</TabsTrigger>
                        </TabsList>
                        <TabsContent value="general">
                            General settings.
                        </TabsContent>
                        <TabsContent value="board">Board settings.</TabsContent>
                    </Tabs>
                </div>
            </Specimen>
        </Section>
    );
}
