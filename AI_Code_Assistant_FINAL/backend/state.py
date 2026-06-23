from typing import List, Dict, TypedDict, Annotated, Optional
import operator

class ProjectState(TypedDict):
    task: str
    project_path: str
    plan: Annotated[List[str], operator.add]          # FIX: proper merge
    tech_stack: str
    file_structure: Dict[str, str]
    code_files: Dict[str, str]
    tests: Dict[str, str]
    errors: Annotated[List[str], operator.add]         # FIX: proper merge
    execution_output: str
    test_results: str
    review_comments: Annotated[List[str], operator.add] # FIX: proper merge
    current_step: int
    iteration: int
    next_agent: str
    logs: Annotated[List[str], operator.add]
    rag_context: str                                    # NEW: retrieved context
