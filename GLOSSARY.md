# Treecc Tools

Editor support and a linter for the `.tc` files that treecc turns into C++ syntax trees.

## Language

**Specification**:
All the declarations treecc reads in one run, from one **Root File** or several and everything they include.
_Avoid_: Project, program

**Root File**:
A `.tc` file given directly to treecc, as opposed to one reached through `%include`.
_Avoid_: Main file, entry point

**Node**:
A type of syntax tree element declared with `%node`, optionally inheriting from one parent **Node**.
_Avoid_: Class, node type

**Operation**:
A function over **Nodes** or enumerated types declared with `%operation`, whose behavior is given by its **Cases**.
_Avoid_: Method, visitor

**Trigger**:
An **Operation** parameter whose type selects the **Case** to run.
_Avoid_: Dispatch argument, selector

**Case**:
A block of code that implements an **Operation** for one combination of **Trigger** types.
_Avoid_: Overload, implementation, handler

**Multiple Dispatch**:
Selecting a **Case** using more than one **Trigger**.
_Avoid_: Multimethod

**Missing Case**:
A combination of non-abstract **Trigger** types that no **Case** of an **Operation** covers.

**Ambiguous Case**:
A **Case** that overlaps another for some combination of **Trigger** types, with neither being more specific for every **Trigger**.

**Valid**:
Said of a **Specification** for which treecc prints no errors, whatever its exit code, and which has no include or inheritance cycles.
_Avoid_: Correct, clean
