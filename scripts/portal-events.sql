-- Transactional invalidations. Only committed rows are numbered by the publisher.
create or replace function rescue_change() returns trigger language plpgsql as $$
declare
  j jsonb := to_jsonb(new);
  topic text := tg_argv[0];
  chat text := j->>'conversation';
  aggregate_id text := new.id;
begin
 if tg_table_name='Conversation' then
   chat:=new.id;
   if tg_op='UPDATE' and old.fence<>new.fence then topic:='ownership.changed'; end if;
 elsif tg_table_name='ActionExecution' then
   select p.conversation into chat from "ResolutionStep" s join "ResolutionPlan" p on (s.tenant,s.plan)=(p.tenant,p.id) where s.tenant=new.tenant and s.execution=new.id;
 elsif tg_table_name='TimelineEvent' then
   aggregate_id:=new.shipment;
 end if;
 insert into "PortalChange"(id,tenant,topic,conversation,aggregate) values(gen_random_uuid(),new.tenant,topic,chat,aggregate_id);
 return new;
end $$;
create or replace trigger rescue_msg after insert on "Message" for each row execute function rescue_change('message.committed');
create or replace trigger rescue_chat after insert or update on "Conversation" for each row execute function rescue_change('case.changed');
create or replace trigger rescue_turn after insert or update on "ConversationTurn" for each row execute function rescue_change('case.changed');
create or replace trigger rescue_case after insert or update on "RescueCase" for each row execute function rescue_change('case.changed');
create or replace trigger rescue_reminder after insert or update on "Reminder" for each row execute function rescue_change('reminder.changed');
create or replace trigger rescue_action after insert or update on "ActionExecution" for each row execute function rescue_change('action.changed');
create or replace trigger rescue_history after insert on "TimelineEvent" for each row execute function rescue_change('timeline.appended');
create or replace trigger rescue_metrics after insert on "Outcome" for each row execute function rescue_change('metrics.invalidated');
create or replace trigger rescue_notes after insert on "CaseNote" for each row execute function rescue_change('timeline.appended');
