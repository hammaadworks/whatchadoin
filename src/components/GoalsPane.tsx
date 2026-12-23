import * as React from 'react';
import TabBar from './TabBar';
import PaneSkeleton from './PaneSkeleton';
import RescanGoalsButton from './RescanGoalsButton';
import {safeLazy} from '../utils/safeLazy';

const RoutineGoalPane = safeLazy(() => import('./RoutineGoalPane'));
const LifePane = safeLazy(() => import('./LifePane'));
const MoneyPane = safeLazy(() => import('./MoneyPane'));

const GOAL_TABS = [{id: 'life', label: 'Life'}, {id: 'routine', label: 'Routine'}, {id: 'money', label: 'Money'}] as const;
type GoalTab = typeof GOAL_TABS[number]['id'];

type LifeProps = React.ComponentProps<typeof LifePane>;
type RoutineProps = React.ComponentProps<typeof RoutineGoalPane>;
type MoneyProps = React.ComponentProps<typeof MoneyPane>;

// One list feeds several panes whose goal types still differ, so each prop must fit every pane it reaches.
interface GoalsPaneProps {
    activeLeftTab: string;
    setActiveLeftTab: (tab: string) => void;
    isPublicView: boolean;
    lifeGoals: LifeProps['lifeGoals'] & NonNullable<RoutineProps['lifeGoals']> & NonNullable<MoneyProps['lifeGoals']>;
    setLifeGoals: LifeProps['setLifeGoals'] & NonNullable<RoutineProps['setLifeGoals']> & NonNullable<MoneyProps['setLifeGoals']>;
    routineGoals: RoutineProps['routineGoals'] & NonNullable<LifeProps['routineGoals']> & NonNullable<MoneyProps['routineGoals']>;
    setRoutineGoals: RoutineProps['setRoutineGoals'] & NonNullable<LifeProps['setRoutineGoals']> & NonNullable<MoneyProps['setRoutineGoals']>;
    moneyGoals: MoneyProps['moneyGoals'] & NonNullable<LifeProps['moneyGoals']> & NonNullable<RoutineProps['moneyGoals']>;
    setMoneyGoals: MoneyProps['setMoneyGoals'] & NonNullable<LifeProps['setMoneyGoals']> & NonNullable<RoutineProps['setMoneyGoals']>;
    habits: NonNullable<LifeProps['habits']> & NonNullable<RoutineProps['habits']> & NonNullable<MoneyProps['habits']>;
    setHabits: NonNullable<LifeProps['setHabits']> & NonNullable<RoutineProps['setHabits']>;
    allWalletGoals: NonNullable<MoneyProps['allWalletGoals']>;
    activeTemplateId: string;
    milestones: Record<string, string>;
    onRoutineGoalBadgeClick: (id: string) => void;
    onLifeGoalBadgeClick: (id: string) => void;
    onNavigateToCoins: () => void;
}

/** The left pane body: the Life / Routine / Money tabs and the goal list of the chosen one. */
export default function GoalsPane({
                                      activeLeftTab, setActiveLeftTab, isPublicView,
                                      lifeGoals, setLifeGoals, routineGoals, setRoutineGoals, moneyGoals, setMoneyGoals,
                                      habits, setHabits, allWalletGoals, activeTemplateId, milestones,
                                      onRoutineGoalBadgeClick, onLifeGoalBadgeClick, onNavigateToCoins
                                  }: GoalsPaneProps) {
    const tabs = (<TabBar label="Goal type" tabs={GOAL_TABS} active={activeLeftTab as GoalTab} onSelect={setActiveLeftTab}
                         style={{background: 'transparent'}}/>);
    // Public Mode hides the rescan (it adds private goals); D32: it runs only when asked
    const headerTabs = isPublicView ? <div className="goals-head">{tabs}</div> : <div className="goals-head">{tabs}<RescanGoalsButton/></div>;

    return (<div style={{
        display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden', minHeight: 0
    }}>
        {activeLeftTab === 'routine' ? (<React.Suspense
            fallback={<PaneSkeleton/>}>
            <RoutineGoalPane isPublicView={isPublicView}
                             routineGoals={routineGoals}
                             setRoutineGoals={setRoutineGoals}
                             habits={habits} setHabits={setHabits}
                             activeTemplateId={activeTemplateId}
                             onRoutineGoalBadgeClick={onRoutineGoalBadgeClick}
                             lifeGoals={lifeGoals}
                             setLifeGoals={setLifeGoals}
                             moneyGoals={moneyGoals}
                             setMoneyGoals={setMoneyGoals}
                             setActiveLeftTab={setActiveLeftTab}
                             headerTabs={headerTabs}
                             milestones={milestones}
            />
        </React.Suspense>) : activeLeftTab === 'money' ? (<React.Suspense
            fallback={<PaneSkeleton/>}>
            <MoneyPane isPublicView={isPublicView}
                       moneyGoals={moneyGoals} setMoneyGoals={setMoneyGoals}
                       habits={habits}
                       headerTabs={headerTabs}
                       allWalletGoals={allWalletGoals}
                       lifeGoals={lifeGoals}
                       routineGoals={routineGoals}
                       setLifeGoals={setLifeGoals}
                       setRoutineGoals={setRoutineGoals}
                       setActiveLeftTab={setActiveLeftTab}
                       milestones={milestones}
                       onNavigateToCoins={onNavigateToCoins}
            />
        </React.Suspense>) : (<React.Suspense
            fallback={<PaneSkeleton/>}>
            <LifePane isPublicView={isPublicView}
                      lifeGoals={lifeGoals} setLifeGoals={setLifeGoals}
                      routineGoals={routineGoals} setRoutineGoals={setRoutineGoals}
                      moneyGoals={moneyGoals} setMoneyGoals={setMoneyGoals}
                      habits={habits} setHabits={setHabits}
                      onLifeGoalBadgeClick={onLifeGoalBadgeClick}
                      setActiveLeftTab={setActiveLeftTab}
                      headerTabs={headerTabs}
                      milestones={milestones}
            />
        </React.Suspense>)}
    </div>);
}
